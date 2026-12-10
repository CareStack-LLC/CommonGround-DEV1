"""What we already know about a family, loaded for the known-values layer.

The result is used in memory for one extraction and then dropped. If it cannot
be loaded the extraction fails closed (the document is not sent)."""
from __future__ import annotations

import logging
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .model import DocRedactionError, KnownEntities, KnownPerson

logger = logging.getLogger(__name__)


def _s(v) -> str:
    return (v or "").strip() if isinstance(v, str) else ""


async def _parent(db: AsyncSession, user_id: Optional[str], role: str) -> Optional[KnownPerson]:
    from app.models.user import User, UserProfile

    if not user_id:
        return None
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        return None
    p = KnownPerson(role=role, first=_s(user.first_name), last=_s(user.last_name))
    if _s(user.email):
        p.emails.append(_s(user.email))
    if _s(user.phone):
        p.phones.append(_s(user.phone))
    prof = (await db.execute(select(UserProfile).where(UserProfile.user_id == user_id))).scalars().first()
    if prof is not None:
        for extra in (_s(prof.first_name), _s(prof.last_name), _s(prof.preferred_name)):
            if extra and extra.lower() not in (p.first.lower(), p.last.lower()):
                p.other_names.append(extra)
        line1 = _s(prof.address_line1)
        if line1:
            street = " ".join(x for x in (line1, _s(prof.address_line2)) if x)
            p.addresses.append(street)
            full = ", ".join(x for x in (street, _s(prof.city), " ".join(
                y for y in (_s(prof.state), _s(prof.zip_code)) if y)) if x)
            if full != street:
                p.addresses.append(full)
    return p


def _named(full: str, role: str, phone: str = "", email: str = "") -> Optional[KnownPerson]:
    if len(full.split()) < 1 or len(full) < 3:
        return None
    return KnownPerson(role=role, full=full, phones=[phone] if phone else [], emails=[email] if email else [])


async def _children(db: AsyncSession, known: KnownEntities, *, family_file_id: Optional[str] = None,
                    case_id: Optional[str] = None) -> None:
    from app.models.child import Child

    cond = Child.family_file_id == family_file_id if family_file_id else Child.case_id == case_id
    seen = {(c.first.lower(), c.last.lower(), c.dob) for c in known.children}
    for ch in (await db.execute(select(Child).where(cond))).scalars().all():
        key = (_s(ch.first_name).lower(), _s(ch.last_name).lower(), ch.date_of_birth)
        if key in seen:
            continue
        seen.add(key)
        known.children.append(KnownPerson(
            role="child", first=_s(ch.first_name), middle=_s(ch.middle_name), last=_s(ch.last_name),
            other_names=[_s(ch.preferred_name)] if _s(ch.preferred_name) else [], dob=ch.date_of_birth))
        for name, phone, email in (
            (_s(ch.pediatrician_name), _s(ch.pediatrician_phone), ""),
            (_s(ch.dentist_name), _s(ch.dentist_phone), ""),
            (_s(ch.therapist_name), _s(ch.therapist_phone), ""),
            (_s(ch.teacher_name), "", _s(ch.teacher_email)),
        ):
            person = _named(name, "other", phone, email)
            if person:
                known.others.append(person)
            else:
                known.phones += [phone] if phone else []
                known.emails += [email] if email else []
        for place in (_s(ch.school_name), _s(ch.school_address)):
            if place:
                known.addresses.append(place)


async def known_for_family_file(db: AsyncSession, family_file_id: str) -> KnownEntities:
    from app.models.custody_exchange import CustodyExchange
    from app.models.family_file import CourtCustodyCase, FamilyFile

    known = KnownEntities()
    fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))).scalar_one_or_none()
    if fam is None:
        return known
    court = (await db.execute(
        select(CourtCustodyCase).where(CourtCustodyCase.family_file_id == family_file_id)
    )).scalars().first()
    roles = {}
    if court is not None:
        roles = {court.petitioner_id: "petitioner", court.respondent_id: "respondent"}
        if _s(court.case_number):
            known.case_numbers.append(_s(court.case_number))
        for name, role in ((_s(court.petitioner_attorney), "attorney"), (_s(court.respondent_attorney), "attorney"),
                           (_s(court.judge_name), "judge")):
            person = _named(name, role)
            if person:
                known.others.append(person)
    for uid, default in ((fam.parent_a_id, "parent_a"), (fam.parent_b_id, "parent_b")):
        p = await _parent(db, uid, roles.get(uid) or default)
        if p:
            known.parents.append(p)
    if isinstance(fam.parent_b_email, str) and "@" in fam.parent_b_email:
        known.emails.append(fam.parent_b_email.strip())
    if _s(fam.default_exchange_location):
        known.addresses.append(_s(fam.default_exchange_location))
    await _children(db, known, family_file_id=family_file_id)
    try:
        locs = (await db.execute(
            select(CustodyExchange.location).where(CustodyExchange.family_file_id == family_file_id)
            .distinct().limit(25)
        )).scalars().all()
        known.addresses += [_s(x) for x in locs if _s(x)]
    except Exception:  # older schemas: exchange locations are a bonus, the patterns still run
        logger.debug("doc_redaction: exchange locations unavailable")
    return known


async def known_for_case(db: AsyncSession, case_id: str) -> KnownEntities:
    """Court-portal uploads: the legacy Case, its participants and children,
    plus the linked family file when there is one."""
    from app.models.case import Case, CaseParticipant

    case = (await db.execute(select(Case).where(Case.id == case_id))).scalar_one_or_none()
    if case is None:
        return KnownEntities()
    known = KnownEntities()
    if getattr(case, "family_file_id", None):
        known = await known_for_family_file(db, case.family_file_id)
    if _s(case.case_number):
        known.case_numbers.append(_s(case.case_number))
    have = {(p.first.lower(), p.last.lower()) for p in known.parents}
    parts = (await db.execute(select(CaseParticipant).where(CaseParticipant.case_id == case_id))).scalars().all()
    for part in parts:
        role = part.role if part.role in ("petitioner", "respondent") else (
            "parent_a" if not known.parents else "parent_b")
        p = await _parent(db, part.user_id, role)
        if p and (p.first.lower(), p.last.lower()) not in have:
            have.add((p.first.lower(), p.last.lower()))
            known.parents.append(p)
    await _children(db, known, case_id=case_id)
    return known


async def known_for_upload(db: AsyncSession, upload) -> KnownEntities:
    """Known values for an AgreementUpload row. Fails closed if they cannot be loaded."""
    try:
        if getattr(upload, "family_file_id", None):
            return await known_for_family_file(db, upload.family_file_id)
        if getattr(upload, "case_id", None):
            return await known_for_case(db, upload.case_id)
        return KnownEntities()
    except Exception as exc:
        logger.error("doc_redaction: could not load known values (%s)", type(exc).__name__)
        raise DocRedactionError("known_values_unavailable") from exc
