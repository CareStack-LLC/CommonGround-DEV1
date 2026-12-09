"""The legacy /exports engine is Case-based (case_exports.case_id -> cases).

Regression: a family-file id passed the membership check and then 500'd on
the foreign key (after first 500ing on a missing matplotlib import).
"""

from datetime import date

import pytest
from fastapi import HTTPException

from tests.security._fixtures import make_family, make_session, make_user


@pytest.mark.asyncio
async def test_family_file_export_is_a_helpful_410():
    from app.api.v1.endpoints.exports import create_export
    from app.schemas.export import ExportRequest

    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    db.add_all([a, b, fam])
    await db.commit()
    req = ExportRequest(case_id=fam.id, package_type="court", date_start=date(2026, 1, 1))
    with pytest.raises(HTTPException) as e:
        await create_export(req, db=db, current_user=a)
    assert e.value.status_code == 410
    assert e.value.detail["code"] == "use_parent_reports" and e.value.detail["redirect"] == "/settings/reports"
    from app.api.v1.endpoints.exports import list_exports
    with pytest.raises(HTTPException) as e:
        await list_exports(fam.id, db=db, current_user=a)
    assert e.value.status_code == 410
    # An outsider still gets 403 (no information about the family file).
    x = make_user("x")
    db.add(x)
    await db.commit()
    with pytest.raises(HTTPException) as e:
        await create_export(req, db=db, current_user=x)
    assert e.value.status_code == 403
    await engine.dispose()


def test_pdf_builder_imports_without_matplotlib():
    import app.services.export.pdf_builder as pb

    assert hasattr(pb, "ExportPDFBuilder")
