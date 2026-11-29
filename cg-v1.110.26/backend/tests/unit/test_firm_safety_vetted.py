"""Firms can't award themselves the safety-vetted badge."""

from app.schemas.professional import FirmCreate, FirmResponse, FirmUpdate


def test_update_ignores_safety_vetted():
    upd = FirmUpdate(safety_vetted=True, headline="Family law")
    assert "safety_vetted" not in upd.model_dump(exclude_unset=True)


def test_create_ignores_safety_vetted():
    fields = FirmCreate.model_fields
    assert "safety_vetted" not in fields


def test_response_still_shows_badge():
    assert "safety_vetted" in FirmResponse.model_fields
