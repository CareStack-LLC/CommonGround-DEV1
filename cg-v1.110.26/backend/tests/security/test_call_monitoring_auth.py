"""Call-monitoring endpoints must only accept data from people on the call.

Regression: the KidComs and parent-call transcript/audio/video endpoints and the
circle-call video endpoint took no user at all. Anyone with a session id could
write transcript lines into the audit trail, trigger interventions and parent
alerts, and run paid Whisper/vision calls. KidComs also accepted a client
`sensitivity_level: "off"`.
"""

from datetime import date
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import HTTPException

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.api.v1.endpoints import circle_calls, kidcoms, parent_calls
from app.models.child import Child
from app.models.kidcoms import KidComsSession
from app.schemas.kidcoms import KidComsTranscriptChunkCreate


# --- parent calls -----------------------------------------------------------

def test_parent_call_rejects_outsider():
    session = SimpleNamespace(parent_a_id="pa", parent_b_id="pb")
    with pytest.raises(HTTPException) as exc:
        parent_calls._require_call_parent(session, SimpleNamespace(id="stranger"))
    assert exc.value.status_code == 403


def test_parent_call_allows_both_parents():
    session = SimpleNamespace(parent_a_id="pa", parent_b_id="pb")
    parent_calls._require_call_parent(session, SimpleNamespace(id="pa"))
    parent_calls._require_call_parent(session, SimpleNamespace(id="pb"))


@pytest.mark.parametrize("func", ["process_transcript_chunk", "process_audio_chunk"])  # video-frame removed
def test_parent_call_endpoints_require_a_user(func):
    import inspect

    params = inspect.signature(getattr(parent_calls, func)).parameters
    assert "current_user" in params


# --- circle calls -----------------------------------------------------------

@pytest_asyncio.fixture
async def db():
    engine, session = await make_session()
    yield session
    await session.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_circle_participant_rules(db):
    pa, pb, outsider = make_user("pa"), make_user("pb"), make_user("x")
    fam = make_family(pa, pb)
    db.add_all([pa, pb, outsider, fam])
    await db.commit()
    session = SimpleNamespace(family_file_id=fam.id, child_id="child-1", circle_contact_id="contact-1")

    ok = [
        {"type": "child", "user": SimpleNamespace(child_id="child-1")},
        {"type": "circle_contact", "user": SimpleNamespace(circle_contact_id="contact-1")},
        {"type": "parent", "user": pb},
    ]
    for participant in ok:
        await circle_calls._require_circle_participant(db, session, participant)

    bad = [
        {"type": "child", "user": SimpleNamespace(child_id="other-child")},
        {"type": "circle_contact", "user": SimpleNamespace(circle_contact_id="other")},
        {"type": "parent", "user": outsider},
    ]
    for participant in bad:
        with pytest.raises(HTTPException) as exc:
            await circle_calls._require_circle_participant(db, session, participant)
        assert exc.value.status_code == 403


# --- KidComs ----------------------------------------------------------------

@pytest_asyncio.fixture
async def kid_session(db):
    pa, pb, outsider = make_user("pa"), make_user("pb"), make_user("x")
    fam = make_family(pa, pb)
    child = Child(
        id=new_id(),
        family_file_id=fam.id,
        first_name="Kid",
        last_name="Test",
        date_of_birth=date(2018, 1, 1),
    )
    session = KidComsSession(
        id=new_id(),
        family_file_id=fam.id,
        child_id=child.id,
        initiated_by_id=pa.id,
        initiated_by_type="parent",
    )
    db.add_all([pa, pb, outsider, fam, child, session])
    # COPPA: verified parental consent, so the child-reaching paths open.
    db.add(consent_for(child.id, fam.id, pa.id))
    await db.commit()
    return {"pa": pa, "outsider": outsider, "session": session}


def _chunk(sensitivity=None):
    return KidComsTranscriptChunkCreate(
        speaker_id="someone",
        speaker_name="Someone",
        content="hello",
        start_time=0.0,
        end_time=1.0,
        sensitivity_level=sensitivity,
    )


@pytest.mark.asyncio
async def test_kidcoms_transcript_rejects_outsider(db, kid_session):
    with pytest.raises(HTTPException) as exc:
        await kidcoms.process_transcript_chunk(
            session_id=kid_session["session"].id,
            chunk_data=_chunk(),
            db=db,
            current_user=kid_session["outsider"],
        )
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_kidcoms_client_cannot_turn_monitoring_off(db, kid_session, monkeypatch):
    seen = {}

    async def fake_analyze(db, chunk, sensitivity_level):
        seen["level"] = sensitivity_level
        return None

    monkeypatch.setattr(
        kidcoms.aria_call_monitor, "analyze_transcript_chunk_realtime", fake_analyze
    )
    result = await kidcoms.process_transcript_chunk(
        session_id=kid_session["session"].id,
        chunk_data=_chunk(sensitivity="off"),
        db=db,
        current_user=kid_session["pa"],
    )
    assert result.message != "ARIA monitoring disabled"
    assert seen["level"] == "strict"  # family default, not the client's "off"
