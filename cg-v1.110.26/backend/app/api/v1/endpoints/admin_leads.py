"""
Admin Lead Generator API - Lead list management, campaigns, and Resend integration.

Endpoints for managing lead lists, importing contacts, creating email campaigns,
generating AI content, and syncing with Resend (segments + broadcasts).

All endpoints require is_admin=True on the authenticated user.
"""

import logging
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, status
from pydantic import BaseModel
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_admin_user
from app.models.user import User

logger = logging.getLogger(__name__)
router = APIRouter()


# =============================================================================
# Request / Response schemas
# =============================================================================

class LeadListCreate(BaseModel):
    name: str
    lead_type: str
    description: Optional[str] = None


class LeadCreate(BaseModel):
    email: str
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    company: Optional[str] = None
    phone: Optional[str] = None
    source: Optional[str] = None
    metadata: Optional[dict] = None


class CampaignCreate(BaseModel):
    name: str
    list_id: str
    template_id: Optional[str] = None
    subject: Optional[str] = None
    body_html: Optional[str] = None
    body_text: Optional[str] = None
    scheduled_at: Optional[str] = None


class CampaignContentRequest(BaseModel):
    tone: Optional[str] = "professional"
    goal: Optional[str] = None
    key_points: Optional[list[str]] = None


class TemplateCreate(BaseModel):
    name: str
    subject: str
    body_html: str
    body_text: Optional[str] = None
    category: Optional[str] = None


class LeadStageUpdate(BaseModel):
    """Sales funnel stage update for a single lead.

    Stages: new | contacted | qualified | negotiation | closed_won | closed_lost
    When stage=closed_lost, lost_reason is required.
    """
    stage: str
    lost_reason: Optional[str] = None  # price, feature_gap, competitor, timing, unresponsive, other
    note: Optional[str] = None


# =============================================================================
# Lead Lists
# =============================================================================

@router.get(
    "/status",
    summary="Admin leads module status (Wave 5 Phase A)",
)
async def get_leads_status(
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Quick health check — returns which leads sub-features are usable in
    this environment. Lets the SuperAdmin UI hide buttons for features
    whose tables haven't been migrated yet, instead of rendering them
    and 503ing on click."""
    from sqlalchemy import text
    from app.core.config import settings

    features = {"lists": True, "campaigns": True, "landing_pages": True, "email": False}
    for table, key in (
        ("lead_lists", "lists"),
        ("lead_campaigns", "campaigns"),
        ("landing_pages", "landing_pages"),
    ):
        try:
            await db.execute(text(f"SELECT 1 FROM {table} LIMIT 1"))
        except Exception:
            # rollback so subsequent probes in the same request aren't blocked
            # by the aborted-transaction state Postgres leaves behind.
            await db.rollback()
            features[key] = False
    features["email"] = bool(getattr(settings, "RESEND_API_KEY", None))
    # Top-level fields mirrored for UI convenience so callers don't have to
    # pattern-match `features.landing_pages` — follows the shape other
    # status endpoints (inbox, reddit) expose.
    return {
        "features": features,
        "landing_pages_table": features["landing_pages"],
        "campaigns_table": features["campaigns"],
        "lists_table": features["lists"],
        "email_configured": features["email"],
    }


class LeadListResponse(BaseModel):
    """Shape of a single lead list returned by GET /admin/leads/lists.

    Mirrors `_list_to_dict` in lead_service.py — declared here so OpenAPI
    surfaces a proper array type (fixes the `response_model=list` warning).
    """
    id: str
    name: str
    description: Optional[str] = None
    lead_type: str
    lead_count: int
    provider_list_id: Optional[str] = None
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


@router.get(
    "/lists",
    summary="List all lead lists",
    response_model=list[LeadListResponse],
)
async def list_lead_lists(
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> list:
    """Return all lead lists with basic metadata."""
    from app.services.lead_service import get_all_lists

    return await get_all_lists(db)


@router.post(
    "/lists",
    summary="Create a new lead list",
    status_code=status.HTTP_201_CREATED,
)
async def create_lead_list(
    body: LeadListCreate,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Create a new lead list for organizing contacts."""
    from app.services.lead_service import create_list

    result = await create_list(db, body.name, body.lead_type, body.description)
    await db.commit()
    return result


@router.get(
    "/lists/{list_id}",
    summary="Get lead list with lead count",
)
async def get_lead_list(
    list_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Get a single lead list with its lead count."""
    from app.services.lead_service import get_list_detail

    result = await get_list_detail(db, list_id)
    if not result:
        raise HTTPException(status_code=404, detail="Lead list not found")
    return result


@router.delete(
    "/lists/{list_id}",
    summary="Delete a lead list",
)
async def delete_lead_list(
    list_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Delete a lead list and its associated leads."""
    from app.services.lead_service import delete_list

    deleted = await delete_list(db, list_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Lead list not found")
    await db.commit()
    return {"deleted": True, "list_id": list_id}


@router.post(
    "/lists/{list_id}/import-csv",
    summary="Import leads from CSV file",
)
async def import_csv(
    list_id: str,
    file: UploadFile = File(...),
    source: str = Query("import", description="Lead source: import, newsletter, blog, event, etc."),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Upload a CSV file to bulk-import leads into a list."""
    from app.services.lead_service import import_csv_to_list

    if not file.filename or not file.filename.endswith(".csv"):
        raise HTTPException(status_code=400, detail="File must be a .csv")

    contents = await file.read()
    result = await import_csv_to_list(db, list_id, contents, source=source)
    await db.commit()
    return result


@router.post(
    "/lists/{list_id}/leads",
    summary="Add a single lead",
    status_code=status.HTTP_201_CREATED,
)
async def add_lead(
    list_id: str,
    body: LeadCreate,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Add a single lead to a list."""
    from app.services.lead_service import add_lead_to_list

    result = await add_lead_to_list(db, list_id, body.model_dump())
    await db.commit()
    return result


@router.get(
    "/lists/{list_id}/leads",
    summary="List leads in a list (paginated)",
)
async def list_leads(
    list_id: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Return paginated leads belonging to a list."""
    from app.services.lead_service import get_leads_paginated

    return await get_leads_paginated(db, list_id, page, page_size)


_VALID_STAGES = {"new", "contacted", "qualified", "negotiation", "closed_won", "closed_lost"}
_VALID_LOST_REASONS = {"price", "feature_gap", "competitor", "timing", "unresponsive", "other"}


@router.patch(
    "/leads/{lead_id}/stage",
    summary="Update lead sales funnel stage (and lost_reason if closed_lost)",
)
async def update_lead_stage(
    lead_id: str,
    body: LeadStageUpdate,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Move a lead through the sales funnel.

    Powers the "Close as lost" UX and the /sales/win-loss aggregation.
    When stage=closed_lost or closed_won, closed_at is auto-stamped.
    """
    from datetime import datetime
    from sqlalchemy import select
    from app.models.lead import Lead

    if body.stage not in _VALID_STAGES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid stage. Must be one of: {sorted(_VALID_STAGES)}",
        )

    if body.stage == "closed_lost":
        if not body.lost_reason:
            raise HTTPException(
                status_code=400,
                detail="lost_reason is required when stage=closed_lost",
            )
        if body.lost_reason not in _VALID_LOST_REASONS:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid lost_reason. Must be one of: {sorted(_VALID_LOST_REASONS)}",
            )

    result = await db.execute(select(Lead).where(Lead.id == lead_id))
    lead = result.scalar_one_or_none()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    lead.stage = body.stage
    if body.stage == "closed_lost":
        lead.lost_reason = body.lost_reason
        lead.closed_at = datetime.utcnow()
    elif body.stage == "closed_won":
        lead.lost_reason = None
        lead.closed_at = datetime.utcnow()
    else:
        # Moving back to an open stage — clear closed metadata
        if lead.closed_at:
            lead.closed_at = None
        if lead.lost_reason:
            lead.lost_reason = None

    # Optional note — stash in metadata_json
    if body.note:
        meta = dict(lead.metadata_json or {})
        notes = list(meta.get("stage_notes", []))
        notes.append({
            "at": datetime.utcnow().isoformat(),
            "stage": body.stage,
            "reason": body.lost_reason,
            "note": body.note,
            "by": getattr(admin_user, "email", None),
        })
        meta["stage_notes"] = notes
        lead.metadata_json = meta

    await db.commit()

    from app.services.lead_service import _lead_to_dict
    return _lead_to_dict(lead)


@router.post(
    "/lists/{list_id}/sync",
    summary="Sync lead list to a Resend segment",
)
async def sync_list(
    list_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Add the leads in a list to its Resend segment (created on first sync)."""
    from app.services.lead_service import sync_list_to_provider

    result = await sync_list_to_provider(db, list_id)
    return result


# =============================================================================
# Campaigns
# =============================================================================

@router.get(
    "/campaigns",
    summary="List campaigns",
)
async def list_campaigns(
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> list:
    """Return all email campaigns."""
    from app.services.lead_service import get_all_campaigns

    return await get_all_campaigns(db)


@router.post(
    "/campaigns",
    summary="Create a campaign",
    status_code=status.HTTP_201_CREATED,
)
async def create_campaign(
    body: CampaignCreate,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Create a new email campaign."""
    from app.services.lead_service import create_campaign as svc_create_campaign

    result = await svc_create_campaign(db, body.model_dump())
    await db.commit()
    return result


@router.post(
    "/campaigns/{campaign_id}/generate-content",
    summary="AI generate email content",
)
async def generate_campaign_content(
    campaign_id: str,
    body: CampaignContentRequest,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Use AI to generate email subject and body for a campaign."""
    from app.services.lead_service import ai_generate_campaign_content

    result = await ai_generate_campaign_content(
        db, campaign_id, body.tone, body.goal, body.key_points
    )
    await db.commit()
    return result


@router.post(
    "/campaigns/{campaign_id}/send",
    summary="Send campaign as a Resend broadcast",
)
async def send_campaign(
    campaign_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Send a campaign to its target list as a Resend broadcast."""
    from app.services.lead_service import send_campaign as svc_send_campaign

    result = await svc_send_campaign(db, campaign_id)
    await db.commit()
    return result


@router.get(
    "/campaigns/{campaign_id}/stats",
    summary="Get campaign stats",
)
async def get_campaign_stats(
    campaign_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Get delivery and engagement stats for a campaign."""
    from app.services.lead_service import get_campaign_stats as svc_get_campaign_stats

    result = await svc_get_campaign_stats(db, campaign_id)
    if not result:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return result


# =============================================================================
# Templates
# =============================================================================

@router.get(
    "/templates",
    summary="List campaign templates",
)
async def list_templates(
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> list:
    """Return all email campaign templates."""
    from app.services.lead_service import get_all_templates

    return await get_all_templates(db)


@router.post(
    "/templates",
    summary="Create a campaign template",
    status_code=status.HTTP_201_CREATED,
)
async def create_template(
    body: TemplateCreate,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Create a new reusable email template."""
    from app.services.lead_service import create_template as svc_create_template

    result = await svc_create_template(db, body.model_dump())
    await db.commit()
    return result


# =============================================================================
# Pipeline & Conversion Tracking
# =============================================================================

@router.get(
    "/pipeline",
    summary="Lead pipeline overview",
)
async def get_pipeline(
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Funnel counts, source breakdown, conversion rate, recent conversions."""
    from app.services.lead_service import get_lead_pipeline

    return await get_lead_pipeline(db)


@router.post(
    "/match-users",
    summary="Match leads to existing users",
)
async def match_users(
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Match lead emails to User accounts, marking converted leads."""
    from app.services.lead_service import match_leads_to_users

    result = await match_leads_to_users(db)
    await db.commit()
    return result


# =============================================================================
# Landing Pages
# =============================================================================

class LandingPageCreate(BaseModel):
    slug: str
    title: str
    headline: str
    subheadline: Optional[str] = None
    hero_image_url: Optional[str] = None
    body_html: str
    cta_text: str = "Get Started Free"
    cta_url: str = "https://www.find-commonground.com/register"
    target_audience: str = "general"
    status: str = "draft"
    seo_title: Optional[str] = None
    seo_description: Optional[str] = None
    utm_source: Optional[str] = None
    utm_medium: Optional[str] = None
    utm_campaign: Optional[str] = None


class LandingPageGenerate(BaseModel):
    target_audience: str
    key_message: str
    tone: str = "professional"
    cta_destination: str = "https://www.find-commonground.com/register"


@router.get(
    "/landing-pages",
    summary="List all landing pages",
)
async def list_landing_pages(
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> list:
    try:
        from app.services.lead_service import get_all_landing_pages
        return await get_all_landing_pages(db)
    except Exception as exc:
        logger.warning("Landing pages query failed (table may not exist): %s", exc)
        await db.rollback()
        return []


@router.post(
    "/landing-pages",
    summary="Create a landing page",
    status_code=status.HTTP_201_CREATED,
)
async def create_landing_page(
    body: LandingPageCreate,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    try:
        from app.services.lead_service import create_landing_page as svc_create
        result = await svc_create(db, body.model_dump())
        await db.commit()
        return result
    except ProgrammingError as exc:
        logger.warning("landing_pages table missing: %s", exc)
        await db.rollback()
        raise HTTPException(status_code=503, detail="Landing pages table not yet created. Run the database migration.")


@router.post(
    "/landing-pages/generate",
    summary="AI-generate a landing page",
)
async def generate_landing_page(
    body: LandingPageGenerate,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Generate a full landing page using AI (Claude) with SEO + UTM.

    If the `landing_pages` table isn't migrated yet we 503 instead of
    returning a 200 with `saved: false` — the old behaviour made the UI
    think the page was saved when it wasn't. Frontend branches on 503
    + the `/admin/leads/status` response to show a migration banner.
    """
    from app.services.lead_service import ai_generate_landing_page, create_landing_page as svc_create

    generated = await ai_generate_landing_page(
        target_audience=body.target_audience,
        key_message=body.key_message,
        tone=body.tone,
        cta_destination=body.cta_destination,
    )
    try:
        result = await svc_create(db, generated)
        await db.commit()
        return result
    except ProgrammingError as exc:
        logger.warning("landing_pages table missing (generate): %s", exc)
        await db.rollback()
        raise HTTPException(
            status_code=503,
            detail="Landing pages table not yet created. Run the database migration.",
        )
    except Exception as exc:
        import traceback
        logger.error("Failed to save landing page to DB: %s\n%s", exc, traceback.format_exc())
        await db.rollback()
        # Genuine save failure (not a missing table) — surface as 500 so the
        # UI can show a real error instead of pretending the save succeeded.
        raise HTTPException(
            status_code=500,
            detail=f"Landing page generated but DB save failed: {exc}",
        )


@router.put(
    "/landing-pages/{page_id}",
    summary="Update a landing page",
)
async def update_landing_page_endpoint(
    page_id: str,
    body: LandingPageCreate,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    try:
        from app.services.lead_service import update_landing_page
        result = await update_landing_page(db, page_id, body.model_dump())
        if not result:
            raise HTTPException(status_code=404, detail="Landing page not found")
        await db.commit()
        return result
    except ProgrammingError as exc:
        logger.warning("landing_pages table missing: %s", exc)
        await db.rollback()
        raise HTTPException(status_code=503, detail="Landing pages table not yet created. Run the database migration.")


@router.post(
    "/landing-pages/{page_id}/publish",
    summary="Publish a landing page",
)
async def publish_landing_page(
    page_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    try:
        from app.services.lead_service import update_landing_page
        result = await update_landing_page(db, page_id, {"status": "published"})
        if not result:
            raise HTTPException(status_code=404, detail="Landing page not found")
        await db.commit()
        return result
    except ProgrammingError as exc:
        logger.warning("landing_pages table missing: %s", exc)
        await db.rollback()
        raise HTTPException(status_code=503, detail="Landing pages table not yet created. Run the database migration.")


@router.delete(
    "/landing-pages/{page_id}",
    summary="Delete a landing page",
)
async def delete_landing_page_endpoint(
    page_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    try:
        from app.services.lead_service import delete_landing_page
        deleted = await delete_landing_page(db, page_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="Landing page not found")
        await db.commit()
        return {"deleted": True}
    except ProgrammingError as exc:
        logger.warning("landing_pages table missing: %s", exc)
        await db.rollback()
        raise HTTPException(status_code=503, detail="Landing pages table not yet created. Run the database migration.")


# =============================================================================
# Public Landing Page API (no auth required — used by frontend)
# =============================================================================

public_router = APIRouter()


@public_router.get(
    "/lp/{slug}",
    summary="Get published landing page by slug",
)
async def get_public_landing_page(
    slug: str,
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Public endpoint — returns a published landing page by slug."""
    from app.services.lead_service import get_landing_page_by_slug

    result = await get_landing_page_by_slug(db, slug)
    if not result or result.get("status") != "published":
        raise HTTPException(status_code=404, detail="Page not found")
    await db.commit()
    return result
