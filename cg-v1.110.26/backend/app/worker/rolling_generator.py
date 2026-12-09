"""
Rolling Instance Generator

Runs daily to ensure exchange instances and obligation instances
are projected forward beyond the initial activation window.

- Exchange instances: maintains 8 weeks ahead
- Obligation instances: maintains 6 months ahead

Run as: python -m app.worker.rolling_generator
Or schedule via Render cron / Celery beat.
"""

import os
import sys
import asyncio
import logging
from datetime import datetime, timedelta, date

from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy import select, func, and_
from app.utils.sentry_helpers import capture_error

logger = logging.getLogger(__name__)

# Initialize Sentry for worker process
_sentry_dsn = os.environ.get("SENTRY_DSN")
if _sentry_dsn:
    try:
        import sentry_sdk
        from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration
        sentry_sdk.init(
            dsn=_sentry_dsn,
            environment=os.environ.get("ENVIRONMENT", "production"),
            release=f"commonground-worker@rolling",
            traces_sample_rate=1.0,
            integrations=[SqlalchemyIntegration()],
        )
        logger.info("Sentry initialized for rolling_generator worker")
    except Exception as e:
        logger.warning(f"Failed to init Sentry for worker: {e}")

# Add project root to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..'))


async def run_rolling_generator():
    """Main entry point for the rolling generator."""
    database_url = os.environ.get("DATABASE_URL", "")
    if not database_url:
        print("DATABASE_URL not set. Cannot run rolling generator.")
        return

    from app.core.database import create_app_engine
    engine = create_app_engine(database_url, app_name="commonground_rolling_generator")
    async_session = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    logger.info(f"Rolling Generator started at {datetime.utcnow().isoformat()}")

    async with async_session() as db:
        try:
            exchanges_created = await _roll_exchange_instances(db)
            obligations_created = await _roll_obligation_instances(db)
            reports_sent = await _send_anniversary_monthly_reports(db)
            expired_requests = await _expire_stale_access_requests(db)
            await db.commit()
            logger.info(f"Done: {exchanges_created} exchanges, {obligations_created} obligations, {reports_sent} monthly reports emailed, {expired_requests} access requests expired")
        except Exception as e:
            await db.rollback()
            logger.error(f"Rolling generator failed: {e}", exc_info=True)
            capture_error(e)
            try:
                import sentry_sdk
                sentry_sdk.capture_exception(e)
            except Exception:
                pass

    await engine.dispose()


async def _roll_exchange_instances(db: AsyncSession) -> int:
    """Roll recurring custody exchanges forward.

    Delegates to app.services.schedule_roller, the single implementation that
    understands the real CustodyExchange recurrence fields. (The old inline
    version queried CustodyExchangeInstance.scheduled_date, which does not
    exist, so this whole cron failed every day before reaching the monthly
    reports and access-request expiry below.) Idempotent, so running it here
    and in the in-process scheduler is safe.
    """
    from app.services.schedule_roller import roll_custody_exchanges

    summary = await roll_custody_exchanges(db)
    for err in summary.errors:
        logger.warning("rolling_generator: exchange roll error: %s", err)
    return summary.exchange_instances_created


async def _roll_obligation_instances(db: AsyncSession) -> int:
    """Roll recurring ClearFund obligations forward (see schedule_roller)."""
    from app.services.schedule_roller import roll_obligations

    summary = await roll_obligations(db)
    for err in summary.errors:
        logger.warning("rolling_generator: obligation roll error: %s", err)
    return summary.obligation_children_created


async def _send_anniversary_monthly_reports(db: AsyncSession) -> int:
    """
    Send monthly reports to parents on their signup anniversary date.

    If a user signed up on the 7th, they get a monthly report on the 7th
    of every month. Runs daily as part of the rolling generator.
    """
    from app.models.user import User, UserProfile
    from app.models.family_file import FamilyFile
    import calendar as cal

    today = date.today()
    current_day = today.day

    # Handle end-of-month edge cases (e.g., signed up on 31st but current month has 28 days)
    last_day_of_month = cal.monthrange(today.year, today.month)[1]

    # Find users whose signup day matches today (or last day if their signup day exceeds month length)
    result = await db.execute(
        select(UserProfile, User).join(User, UserProfile.user_id == User.id).where(
            User.is_active == True,
            UserProfile.subscription_status.in_(["active", "trialing"]),
        )
    )
    rows = result.all()

    if not rows:
        return 0

    sent = 0
    for profile, user in rows:
        # Determine the user's anniversary day
        signup_date = user.created_at if hasattr(user, 'created_at') and user.created_at else None
        if not signup_date:
            continue

        # The first report is due a month after signup, not on signup day
        # (a parent who joined this morning got "your November report").
        if (today - signup_date.date()).days < 28:
            continue

        anniversary_day = signup_date.day
        # If signup day exceeds current month length, use last day of month
        effective_day = min(anniversary_day, last_day_of_month)

        if current_day != effective_day:
            continue

        # Skip if user has no active family files
        ff_result = await db.execute(
            select(FamilyFile).where(
                FamilyFile.status == "active",
                (FamilyFile.parent_a_id == str(user.id)) | (FamilyFile.parent_b_id == str(user.id))
            )
        )
        family_files = ff_result.scalars().all()

        if not family_files:
            continue

        # Determine report period (previous month)
        if today.month == 1:
            report_month = 12
            report_year = today.year - 1
        else:
            report_month = today.month - 1
            report_year = today.year

        month_name = cal.month_name[report_month]

        for ff in family_files:
            try:
                # Generate the monthly report PDF
                from app.services.reports.monthly_report_service import MonthlyReportService
                service = MonthlyReportService(db)
                pdf_bytes, summary = await service.generate_monthly_report(
                    family_file_id=str(ff.id),
                    month=report_month,
                    year=report_year,
                )

                # Email the parent
                from app.services.email import email_service
                await email_service.send_monthly_report(
                    to_email=user.email,
                    to_name=user.first_name or "Parent",
                    month_name=month_name,
                    year=report_year,
                    family_file_name=ff.title or "Family File",
                    compliance_rate=summary.get("compliance_rate", 0) if isinstance(summary, dict) else 0,
                    total_exchanges=summary.get("total_exchanges", 0) if isinstance(summary, dict) else 0,
                    on_time_count=summary.get("on_time_count", 0) if isinstance(summary, dict) else 0,
                    completed_exchanges=summary.get("completed_exchanges", 0) if isinstance(summary, dict) else 0,
                    missed_exchanges=summary.get("missed_exchanges", 0) if isinstance(summary, dict) else 0,
                    gps_verified_count=summary.get("gps_verified_count", 0) if isinstance(summary, dict) else 0,
                    message_count=summary.get("message_count", 0) if isinstance(summary, dict) else 0,
                    full_report_url=f"{email_service.frontend_url}/reports",
                )
                sent += 1
                logger.info(f"Monthly report emailed to {user.email} for {ff.title} ({month_name} {report_year})")

            except Exception as e:
                logger.warning(f"Failed to send monthly report to {user.email} for family file {ff.id}: {e}")
                continue

    return sent


async def _expire_stale_access_requests(db: AsyncSession) -> int:
    """Transition PENDING access requests past their expires_at to EXPIRED."""
    from app.models.professional import ProfessionalAccessRequest, AccessRequestStatus
    from sqlalchemy import update

    now = datetime.utcnow()

    result = await db.execute(
        update(ProfessionalAccessRequest)
        .where(
            ProfessionalAccessRequest.status == AccessRequestStatus.PENDING.value,
            ProfessionalAccessRequest.expires_at < now,
        )
        .values(status=AccessRequestStatus.EXPIRED.value)
    )

    expired_count = result.rowcount
    if expired_count:
        logger.info(f"Expired {expired_count} stale professional access requests")

    return expired_count


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(run_rolling_generator())
