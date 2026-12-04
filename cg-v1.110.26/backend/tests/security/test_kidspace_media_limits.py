"""KidSpace media limits are enforced on the server.

Covers: sign-in required for lists, age band always applied for a child (the
youngest band when the age is unknown), hidden titles, screen-time budget at
playback and renewal, short-lived grants, and Watch Together resolving a
library id with the child's own limits.
"""

from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import FastAPI, HTTPException
from httpx import ASGITransport, AsyncClient
from starlette.requests import Request

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app.api.v1.endpoints import kidcoms as kidcoms_endpoints
from app.api.v1.endpoints import kidspace_media as km
from app.core.database import get_db
from app.core.security import create_access_token
from app.models.child import Child
from app.models.kidcoms import (
    ChildUser,
    CircleUser,
    KidComsSession,
    KidComsSettings,
    KidSpaceUsage,
)
from app.models.kidspace_media import KidSpaceBook, KidSpaceMovie
from app.services import kidspace_access as access


def _req(token=None, headers=None):
    raw = [(b"authorization", f"Bearer {token}".encode())] if token else []
    raw += [(k.encode(), v.encode()) for k, v in (headers or {}).items()]
    return Request({"type": "http", "method": "GET", "path": "/", "headers": raw})


def _movie(title, age_min=3, age_max=12, **kw):
    return KidSpaceMovie(
        id=new_id(), title=title, age_min=age_min, age_max=age_max,
        video_url=f"https://media.example.com/{title}.mp4",
        is_visible=kw.pop("is_visible", True), is_approved=kw.pop("is_approved", True),
        is_featured=False, view_count=0, total_minutes_watched=0, **kw,
    )


@pytest_asyncio.fixture
async def ctx():
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    this_year = date.today().year
    child = Child(id=new_id(), family_file_id=fam.id, first_name="K", last_name="T",
                  date_of_birth=date(this_year - 8, 1, 1), status="active")
    child_user = ChildUser(id=new_id(), child_id=child.id, family_file_id=fam.id,
                           username="kid", is_active=True)
    # A child sign-in whose profile row is gone: age unknown.
    no_dob_user = ChildUser(id=new_id(), child_id=new_id(), family_file_id=fam.id,
                            username="mystery", is_active=True)
    contact_id = new_id()
    circle_user = CircleUser(id=new_id(), circle_contact_id=contact_id,
                             email="gran@test.com", is_active=True)
    other_circle_user = CircleUser(id=new_id(), circle_contact_id=new_id(),
                                   email="stranger@test.com", is_active=True)

    little = _movie("little", 3, 5)          # too young for an 8-year-old
    middle = _movie("middle", 6, 9)
    big = _movie("big", 10, 12)              # too old
    hidden = _movie("hidden", 3, 12)         # parents hid this one
    pending = _movie("pending", 3, 12, is_approved=False)
    mux = _movie("muxed", 3, 12, playback_provider="mux", mux_playback_id="PLAYBACK123")
    book = KidSpaceBook(id=new_id(), title="story", age_min=3, age_max=12,
                        pdf_url="https://media.example.com/story.pdf", is_visible=True,
                        is_approved=True, is_featured=False, read_count=0, total_pages_turned=0)

    settings = KidComsSettings(family_file_id=fam.id, media_daily_minutes=3,
                               blocked_media_ids=[hidden.id])
    session = KidComsSession(id=new_id(), family_file_id=fam.id, child_id=child.id,
                             circle_contact_id=contact_id, initiated_by_id=contact_id,
                             initiated_by_type="circle_contact")
    db.add_all([a, b, fam, child, child_user, no_dob_user, circle_user, other_circle_user,
                little, middle, big, hidden, pending, mux, book, settings, session])
    # COPPA: verified parental consent, so the child-reaching paths open.
    db.add_all([consent_for(child.id, fam.id, a.id), consent_for(no_dob_user.child_id, fam.id, a.id)])
    await db.commit()

    def token(sub, kind, **extra):
        return create_access_token({"sub": sub, "type": kind, **extra})

    async def viewer(tok):
        return await access.authenticate_viewer(_req(tok), db)

    yield SimpleNamespace(
        db=db, fam=fam, child=child, session=session, parent=a,
        little=little, middle=middle, big=big, hidden=hidden, pending=pending, mux=mux, book=book,
        child_token=token(child_user.id, "child_user", child_id=child.id, family_file_id=fam.id),
        no_dob_token=token(no_dob_user.id, "child_user"),
        contact_token=token(circle_user.id, "circle_user", family_file_id=fam.id),
        stranger_token=token(other_circle_user.id, "circle_user"),
        parent_token=token(a.id, "access"),
        viewer=viewer,
    )
    await db.close()
    await engine.dispose()


async def _list_movies(c, viewer, **kw):
    params = dict(genre_id=None, age=None, limit=50, offset=0, session_id=None, child_id=None)
    params.update(kw)
    out = await km.list_visible_movies(db=c.db, viewer=viewer, **params)
    return {m["title"] for m in out["movies"]}, out["movies"]


async def _start(c, viewer, kind, title_id, session_id=None):
    return await km.playback_start(
        km.PlaybackStartIn(kind=kind, id=title_id, session_id=session_id), db=c.db, viewer=viewer
    )


def _code(excinfo):
    detail = excinfo.value.detail
    return detail["code"] if isinstance(detail, dict) else detail


# --- 1. Lists need a sign-in, and a child's age band is always applied --------

@pytest.mark.asyncio
async def test_unauthenticated_list_is_401(ctx):
    app = FastAPI()
    app.include_router(km.router, prefix="/kidspace")

    async def _db():
        yield ctx.db

    app.dependency_overrides[get_db] = _db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        for path in ("/kidspace/movies", "/kidspace/books", "/kidspace/theater/content"):
            assert (await client.get(path)).status_code == 401, path
        res = await client.post("/kidspace/playback/start", json={"kind": "movie", "id": "x"})
        assert res.status_code == 401
        ok = await client.get(
            "/kidspace/movies", headers={"Authorization": f"Bearer {ctx.child_token}"}
        )
        assert ok.status_code == 200


@pytest.mark.asyncio
async def test_child_gets_own_age_band_and_no_hidden_titles(ctx):
    viewer = await ctx.viewer(ctx.child_token)
    # A client-sent age is ignored for a child.
    titles, movies = await _list_movies(ctx, viewer, age=12)
    assert titles == {"middle", "muxed"}
    # Lists carry details only: nothing playable.
    for m in movies:
        assert not ({"video_url", "trailer_url", "mux_playback_id"} & set(m))
    books = await km.list_visible_books(genre_id=None, age=None, limit=50, offset=0,
                                        session_id=None, child_id=None, db=ctx.db, viewer=viewer)
    assert "pdf_url" not in books["books"][0]


@pytest.mark.asyncio
async def test_child_without_date_of_birth_gets_youngest_band(ctx):
    assert access.child_age_or_youngest(None) == access.YOUNGEST_AGE
    assert access.child_age_or_youngest(SimpleNamespace(date_of_birth=None)) == access.YOUNGEST_AGE

    viewer = await ctx.viewer(ctx.no_dob_token)
    titles, _ = await _list_movies(ctx, viewer)
    assert "little" in titles
    assert not ({"middle", "big"} & titles)  # not "everything"
    with pytest.raises(HTTPException) as exc:
        await _start(ctx, viewer, "movie", ctx.big.id)
    assert exc.value.status_code == 403 and _code(exc) == "age"


@pytest.mark.asyncio
async def test_theater_content_applies_child_filter_and_has_no_urls(ctx):
    viewer = await ctx.viewer(ctx.child_token)
    out = await km.list_theater_content(
        category=None, content_type=None, search=None, age=12, limit=50, offset=0,
        session_id=None, child_id=None, db=ctx.db, viewer=viewer,
    )
    assert {i["title"] for i in out["items"]} == {"middle", "muxed", "story"}
    assert all("content_url" not in i for i in out["items"])


# --- 2. Playback: hidden titles, age, approval, budget, grants ----------------

@pytest.mark.asyncio
async def test_hidden_title_playback_refused(ctx):
    viewer = await ctx.viewer(ctx.child_token)
    with pytest.raises(HTTPException) as exc:
        await _start(ctx, viewer, "movie", ctx.hidden.id)
    assert exc.value.status_code == 403 and _code(exc) == "hidden"
    with pytest.raises(HTTPException) as exc:
        await _start(ctx, viewer, "movie", ctx.pending.id)
    assert exc.value.status_code == 404 and _code(exc) == "not_available"


@pytest.mark.asyncio
async def test_start_returns_grant_and_never_the_file_address(ctx):
    viewer = await ctx.viewer(ctx.child_token)
    out = await _start(ctx, viewer, "movie", ctx.middle.id)
    assert out["grant"] and out["expires_in"] == access.GRANT_TTL_SECONDS
    assert out["playback"]["provider"] == "direct"
    assert out["playback"]["media_path"].startswith("/api/v1/kidspace/playback/media/")
    assert "media.example.com" not in str(out)
    assert out["usage"]["used_minutes"] == 1  # the grant's minute is counted when issued

    book = await _start(ctx, viewer, "book", ctx.book.id)
    assert book["playback"]["provider"] == "pdf" and "media.example.com" not in str(book)

    mux = await _start(ctx, viewer, "movie", ctx.mux.id)
    assert mux["playback"] == {"provider": "mux", "mux_playback_id": "PLAYBACK123",
                               "mux_token": None}


@pytest.mark.asyncio
async def test_budget_exhausted_refuses_playback_and_renewal(ctx):
    viewer = await ctx.viewer(ctx.child_token)
    first = await _start(ctx, viewer, "movie", ctx.middle.id)

    # The parents allow 3 minutes; say they are used up.
    from sqlalchemy import select
    row = (await ctx.db.execute(select(KidSpaceUsage))).scalar_one()
    row.minutes = 3
    await ctx.db.commit()

    with pytest.raises(HTTPException) as exc:
        await _start(ctx, viewer, "movie", ctx.middle.id)
    assert exc.value.status_code == 403 and _code(exc) == "time_up"
    with pytest.raises(HTTPException) as exc:
        await km.playback_renew(km.PlaybackRenewIn(grant=first["grant"]), db=ctx.db, viewer=viewer)
    assert exc.value.status_code == 403 and _code(exc) == "time_up"
    with pytest.raises(HTTPException) as exc:
        await _start(ctx, viewer, "book", ctx.book.id)
    assert _code(exc) == "time_up"


@pytest.mark.asyncio
async def test_renewals_count_time_until_the_budget_runs_out(ctx):
    """A player that never calls the heartbeat still uses up the budget."""
    from sqlalchemy import select

    viewer = await ctx.viewer(ctx.child_token)
    grant = (await _start(ctx, viewer, "movie", ctx.middle.id))["grant"]  # minute 1
    for expected in (2, 3):
        row = (await ctx.db.execute(select(KidSpaceUsage))).scalar_one()
        row.last_heartbeat_at = datetime.utcnow() - timedelta(seconds=61)
        await ctx.db.commit()
        out = await km.playback_renew(km.PlaybackRenewIn(grant=grant), db=ctx.db, viewer=viewer)
        assert out["usage"]["used_minutes"] == expected
        assert "playback" not in out  # a renewal never re-issues the stream
        grant = out["grant"]
    with pytest.raises(HTTPException) as exc:
        await km.playback_renew(km.PlaybackRenewIn(grant=grant), db=ctx.db, viewer=viewer)
    assert _code(exc) == "time_up"


@pytest.mark.asyncio
async def test_expired_or_foreign_grant_is_refused(ctx):
    viewer = await ctx.viewer(ctx.child_token)
    policies = await access.resolve_policies(ctx.db, viewer)
    expired = access._issue(access.GRANT_TYPE, viewer, policies, "movie", ctx.middle.id, -5)
    with pytest.raises(HTTPException) as exc:
        await km.playback_renew(km.PlaybackRenewIn(grant=expired), db=ctx.db, viewer=viewer)
    assert exc.value.status_code == 401 and _code(exc) == "grant_expired"

    # A sign-in token, a stream token, or someone else's grant is not a grant.
    for bad in (ctx.child_token, access.issue_media_token(viewer, policies, "movie", ctx.middle.id),
                "nonsense"):
        with pytest.raises(HTTPException) as exc:
            await km.playback_renew(km.PlaybackRenewIn(grant=bad), db=ctx.db, viewer=viewer)
        assert exc.value.status_code == 401 and _code(exc) == "grant_invalid"
    good = (await _start(ctx, viewer, "movie", ctx.middle.id))["grant"]
    parent = await ctx.viewer(ctx.parent_token)
    with pytest.raises(HTTPException) as exc:
        await km.playback_renew(km.PlaybackRenewIn(grant=good), db=ctx.db, viewer=parent)
    assert _code(exc) == "grant_invalid"


@pytest.mark.asyncio
async def test_renewal_refused_once_parents_hide_the_title(ctx):
    viewer = await ctx.viewer(ctx.child_token)
    out = await _start(ctx, viewer, "movie", ctx.middle.id)
    from sqlalchemy import select
    settings = (await ctx.db.execute(select(KidComsSettings))).scalar_one()
    settings.blocked_media_ids = [ctx.hidden.id, ctx.middle.id]
    await ctx.db.commit()
    with pytest.raises(HTTPException) as exc:
        await km.playback_renew(km.PlaybackRenewIn(grant=out["grant"]), db=ctx.db, viewer=viewer)
    assert _code(exc) == "hidden"
    # ...and the stream itself stops, not only the renewals.
    token = out["playback"]["media_path"].rsplit("/", 1)[1]
    with pytest.raises(HTTPException) as exc:
        await km.playback_media(token, _req(), db=ctx.db)
    assert _code(exc) == "hidden"


@pytest.mark.asyncio
async def test_stream_stops_when_the_player_stops_renewing(ctx):
    viewer = await ctx.viewer(ctx.child_token)
    policies = await access.resolve_policies(ctx.db, viewer)
    # A stream token issued a while ago, with no renewal or heartbeat since.
    stale = create_access_token(
        {"type": access.MEDIA_TYPE, "vk": "child", "vid": viewer.subject_id,
         "cids": [[p.child_id, p.family_file_id] for p in policies], "k": "movie",
         "tid": ctx.middle.id,
         "iat": datetime.utcnow() - timedelta(seconds=access.LIVENESS_SECONDS + 60)},
        expires_delta=timedelta(hours=1),
    )
    with pytest.raises(HTTPException) as exc:
        await km.playback_media(stale, _req(), db=ctx.db)
    assert exc.value.status_code == 403 and _code(exc) == "grant_expired"

    # A grant is not a stream token, and the reverse.
    grant = (await _start(ctx, viewer, "movie", ctx.middle.id))["grant"]
    with pytest.raises(HTTPException) as exc:
        await km.playback_media(grant, _req(), db=ctx.db)
    assert _code(exc) == "grant_invalid"


@pytest.mark.asyncio
async def test_granted_stream_serves_bytes_without_exposing_the_address(ctx, monkeypatch):
    import httpx

    seen = {}

    def upstream(request):
        seen["url"], seen["range"] = str(request.url), request.headers.get("range")
        return httpx.Response(206, content=b"moviebytes", headers={
            "content-type": "video/mp4", "content-range": "bytes 0-9/10"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx, "AsyncClient",
        lambda **kw: real_client(transport=httpx.MockTransport(upstream), **kw),
    )
    viewer = await ctx.viewer(ctx.child_token)
    out = await _start(ctx, viewer, "movie", ctx.middle.id)
    token = out["playback"]["media_path"].rsplit("/", 1)[1]
    res = await km.playback_media(token, _req(headers={"range": "bytes=0-"}), db=ctx.db)
    body = b"".join([chunk async for chunk in res.body_iterator])
    assert res.status_code == 206 and body == b"moviebytes"
    assert seen["url"] == "https://media.example.com/middle.mp4"
    assert seen["range"] == f"bytes=0-{km._MEDIA_SLICE_BYTES - 1}"
    assert res.headers["cache-control"] == "private, no-store"
    assert "media.example.com" not in str(dict(res.headers))


def test_movie_ranges_are_served_in_bounded_slices():
    cap = 100
    assert km._clamp_range(None, cap) == "bytes=0-99"
    assert km._clamp_range("bytes=0-", cap) == "bytes=0-99"
    assert km._clamp_range("bytes=500-", cap) == "bytes=500-599"
    assert km._clamp_range("bytes=10-20", cap) == "bytes=10-20"
    assert km._clamp_range("bytes=10-9999", cap) == "bytes=10-109"
    assert km._clamp_range("bytes=-5000", cap) == "bytes=-100"


# --- 3. Watch Together: a library id, resolved with the child's limits --------

@pytest.mark.asyncio
async def test_theater_resolves_by_id_with_the_childs_filters(ctx):
    child = await ctx.viewer(ctx.child_token)
    contact = await ctx.viewer(ctx.contact_token)
    sid = ctx.session.id

    # The contact in the call sees and plays only what suits that child.
    titles, _ = await _list_movies(ctx, contact, session_id=sid)
    assert titles == {"middle", "muxed"}
    out = await _start(ctx, contact, "movie", ctx.middle.id, session_id=sid)
    assert out["usage"] is None  # screen time is the child's, not the adult's
    for refused, code in ((ctx.big, "age"), (ctx.hidden, "hidden")):
        with pytest.raises(HTTPException) as exc:
            await _start(ctx, contact, "movie", refused.id, session_id=sid)
        assert _code(exc) == code

    # Whatever id a peer sends, the child's device resolves it with the child's
    # own sign-in: a title outside the child's limits never plays.
    for refused, code in ((ctx.big, "age"), (ctx.hidden, "hidden")):
        with pytest.raises(HTTPException) as exc:
            await _start(ctx, child, "movie", refused.id, session_id=sid)
        assert _code(exc) == code
    assert (await _start(ctx, child, "movie", ctx.middle.id, session_id=sid))["grant"]

    # A parent in the call gets the child's filter too; outside a call, the
    # whole approved catalogue (they manage it).
    parent = await ctx.viewer(ctx.parent_token)
    titles, _ = await _list_movies(ctx, parent, session_id=sid)
    assert titles == {"middle", "muxed"}
    titles, _ = await _list_movies(ctx, parent)
    assert titles == {"little", "middle", "big", "hidden", "muxed"}


@pytest.mark.asyncio
async def test_contact_outside_the_call_gets_nothing(ctx):
    stranger = await ctx.viewer(ctx.stranger_token)
    with pytest.raises(HTTPException) as exc:
        await _list_movies(ctx, stranger, session_id=ctx.session.id)
    assert exc.value.status_code == 403 and _code(exc) == "not_in_session"
    with pytest.raises(HTTPException) as exc:
        await _list_movies(ctx, stranger)  # no child linked to them at all
    assert exc.value.status_code == 403
    with pytest.raises(HTTPException) as exc:
        await _start(ctx, stranger, "movie", ctx.middle.id, session_id=ctx.session.id)
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_no_endpoint_approves_a_video_link(ctx):
    """Server-side ALLOW_OPEN_YOUTUBE=false: links are refused, whatever the
    client claims about strictness or allow-lists."""
    for payload in (
        {"content_type": "youtube", "url": "https://youtu.be/dQw4w9WgXcQ", "strict": False},
        {"content_type": "youtube", "url": "https://youtu.be/dQw4w9WgXcQ",
         "override_video_ids": ["dQw4w9WgXcQ"]},
        {"content_type": "video", "url": "https://example.com/anything.mp4"},
    ):
        out = await kidcoms_endpoints.validate_theater_content(payload, current_user=ctx.parent)
        assert out == {"allowed": False, "reason": "library_only"}
    # The playback request has no field that could carry an address.
    assert set(km.PlaybackStartIn.model_fields) == {"kind", "id", "session_id", "child_id"}
