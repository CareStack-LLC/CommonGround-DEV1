"""
KidSpace Media API - admin CRUD and public read for movies, books, authors, genres.

Admin endpoints handle file uploads to Supabase kidspace-media bucket.
Library endpoints serve visible content to signed-in parents, children and
Circle contacts only. Lists carry no playable address: playback goes through
``/kidspace/playback/start``, which checks approval, age band, hidden titles
and today's screen time before it hands out a short-lived grant
(see ``app/services/kidspace_access.py``).
"""

import logging
from datetime import datetime, timedelta
from typing import List, Optional
from uuid import uuid4

from fastapi.security import HTTPAuthorizationCredentials
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, desc
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_admin_user, decode_token
from app.models.user import User
from app.models.kidspace_media import KidSpaceGenre, KidSpaceAuthor, KidSpaceMovie, KidSpaceBook
from app.services import kidspace_access as access
from app.services.kidspace_access import ChildPolicy, Viewer
from app.services.storage import SupabaseStorageService

logger = logging.getLogger(__name__)
router = APIRouter()

KIDSPACE_MEDIA_BUCKET = "kidspace-media"


async def get_media_viewer(request: Request, db: AsyncSession = Depends(get_db)) -> Viewer:
    """Signed-in parent, child or Circle contact. Everyone else gets 401."""
    return await access.authenticate_viewer(request, db)


# =============================================================================
# Helper serializers
# =============================================================================

def _genre_to_dict(g: KidSpaceGenre) -> dict:
    return {
        "id": str(g.id),
        "name": g.name,
        "description": g.description,
        "icon_emoji": g.icon_emoji,
        "created_at": g.created_at.isoformat() if g.created_at else None,
    }


def _author_to_dict(a: KidSpaceAuthor) -> dict:
    return {
        "id": str(a.id),
        "name": a.name,
        "bio": a.bio,
        "photo_url": a.photo_url,
        "is_featured": a.is_featured,
        "showcase_book_id": a.showcase_book_id,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


def _movie_to_dict(m: KidSpaceMovie) -> dict:
    return {
        "id": str(m.id),
        "title": m.title,
        "description": m.description,
        "duration_minutes": m.duration_minutes,
        "age_min": m.age_min,
        "age_max": m.age_max,
        "genre_id": m.genre_id,
        "poster_url": m.poster_url,
        "video_url": m.video_url,
        "trailer_url": m.trailer_url,
        # Frontend chooses <MuxPlayer> vs <video> based on playback_provider.
        # `mux_asset_id` is NOT included here — asset_id is an admin-facing
        # internal identifier; only `mux_playback_id` is playback-relevant.
        "playback_provider": getattr(m, "playback_provider", "direct"),
        "mux_playback_id": getattr(m, "mux_playback_id", None),
        "is_featured": m.is_featured,
        "is_visible": m.is_visible,
        "view_count": m.view_count,
        "total_minutes_watched": m.total_minutes_watched,
        "created_at": m.created_at.isoformat() if m.created_at else None,
    }


def _book_to_dict(b: KidSpaceBook) -> dict:
    # `b.author` is loaded via the relationship when the query eager-loads
    # (`selectinload`) or lazy-loads inside an async session. When neither
    # is set up, fall back to None so the UI can still render.
    author_name: Optional[str] = None
    try:
        if b.author is not None:
            author_name = b.author.name
    except Exception:  # pragma: no cover — relationship not loaded
        author_name = None
    return {
        "id": str(b.id),
        "title": b.title,
        "author_id": b.author_id,
        "author_name": author_name,
        "description": b.description,
        "page_count": b.page_count,
        "age_min": b.age_min,
        "age_max": b.age_max,
        "genre_id": b.genre_id,
        "cover_url": b.cover_url,
        "pdf_url": b.pdf_url,
        "is_featured": b.is_featured,
        "is_visible": b.is_visible,
        "read_count": b.read_count,
        "total_pages_turned": b.total_pages_turned,
        "created_at": b.created_at.isoformat() if b.created_at else None,
    }


# Playable addresses. Admin responses keep them; library lists never do.
_MOVIE_SOURCE_FIELDS = ("video_url", "trailer_url", "mux_playback_id")
_BOOK_SOURCE_FIELDS = ("pdf_url",)


def _movie_meta(m: KidSpaceMovie) -> dict:
    """A movie as the library shows it: details only, nothing playable."""
    data = _movie_to_dict(m)
    for key in _MOVIE_SOURCE_FIELDS:
        data.pop(key, None)
    return data


def _book_meta(b: KidSpaceBook) -> dict:
    """A book as the library shows it: details only, no file address."""
    data = _book_to_dict(b)
    for key in _BOOK_SOURCE_FIELDS:
        data.pop(key, None)
    return data


# =============================================================================
# LIBRARY ENDPOINTS (signed-in parents, children and Circle contacts)
# =============================================================================

async def _child_blocked_ids(request: Request, db: AsyncSession = Depends(get_db)) -> set:
    """Titles the signed-in child's parents have hidden (empty for others)."""
    ctx = await _child_claims(request, db)
    if not ctx:
        return set()
    from app.models.kidcoms import KidComsSettings

    row = (
        await db.execute(
            select(KidComsSettings.blocked_media_ids).where(
                KidComsSettings.family_file_id == ctx["family_file_id"]
            )
        )
    ).first()
    return set((row[0] or []) if row else [])


async def _child_claims(request: Request, db: AsyncSession) -> Optional[dict]:
    """Child token claims, or None for anyone else.

    COPPA: a child token without verified parental consent is refused with
    403 ``parental_consent_required`` (same gate as get_current_child_user).
    """
    from app.core.auth_cookies import CHILD_COOKIE_NAME

    from app.core.security import participant_token

    auth = request.headers.get("authorization") or ""
    bearer = None
    if auth.lower().startswith("bearer "):
        bearer = HTTPAuthorizationCredentials(scheme="Bearer", credentials=auth.split(" ", 1)[1].strip())
    token = participant_token(request, bearer, CHILD_COOKIE_NAME) or ""
    if not token:
        return None
    try:
        payload = decode_token(token)
    except Exception:
        return None
    if payload.get("type") != "child_user" or not payload.get("child_id"):
        return None
    from app.services.parental_consent import require_child_consent

    await require_child_consent(db, str(payload["child_id"]))
    return {"child_id": payload["child_id"], "family_file_id": payload.get("family_file_id")}


class UsageOut(BaseModel):
    used_minutes: int
    limit_minutes: Optional[int]
    remaining_minutes: Optional[int]
    locked: bool


def _usage_out(usage: access.Usage) -> UsageOut:
    return UsageOut(
        used_minutes=usage.used_minutes,
        limit_minutes=usage.limit_minutes,
        remaining_minutes=usage.remaining_minutes,
        locked=usage.locked,
    )


async def _usage_summary(db: AsyncSession, child_id: str, family_file_id: Optional[str]) -> UsageOut:
    return _usage_out(await access.usage_for(db, child_id, family_file_id))


@router.get("/usage/today", response_model=UsageOut, summary="Child's screen time today")
async def usage_today(request: Request, db: AsyncSession = Depends(get_db)) -> UsageOut:
    ctx = await _child_claims(request, db)
    if not ctx:
        raise HTTPException(status_code=401, detail="Child sign-in required")
    return await _usage_summary(db, ctx["child_id"], ctx["family_file_id"])


@router.post("/usage/heartbeat", response_model=UsageOut, summary="Count a minute of watching/reading")
async def usage_heartbeat(request: Request, db: AsyncSession = Depends(get_db)) -> UsageOut:
    """Sent once a minute while a child is watching or reading. Counts at most
    one minute per 50 seconds, so a looping client can't burn the budget."""
    ctx = await _child_claims(request, db)
    if not ctx:
        raise HTTPException(status_code=401, detail="Child sign-in required")
    await access.count_minute(db, ctx["child_id"])
    return await _usage_summary(db, ctx["child_id"], ctx["family_file_id"])


async def _visible_titles(
    db: AsyncSession,
    model,
    policies: List[ChildPolicy],
    *,
    genre_id: Optional[str] = None,
    search: Optional[str] = None,
    preview_age: Optional[int] = None,
) -> list:
    """Approved, visible titles that suit every child whose limits apply.

    ``preview_age`` only narrows further and is honoured for parents alone
    (callers pass None for children and contacts).
    """
    query = select(model).where(model.is_visible == True, model.is_approved == True)  # noqa: E712
    if genre_id:
        query = query.where(model.genre_id == genre_id)
    if search:
        query = query.where(model.title.ilike(f"%{search}%"))
    ages = [p.age for p in policies]
    if preview_age is not None:
        ages.append(preview_age)
    for a in ages:
        query = query.where(model.age_min <= a, model.age_max >= a)
    query = query.order_by(desc(model.is_featured), desc(model.created_at))
    rows = (await db.execute(query)).scalars().all()
    # Hidden titles are dropped before paging so a page is never short.
    return [t for t in rows if access.refusal_reason(t, policies) is None]


@router.get(
    "/movies",
    summary="List movies this viewer may see (sign-in required)",
)
async def list_visible_movies(
    genre_id: Optional[str] = Query(None),
    age: Optional[int] = Query(None, ge=1, le=18),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session_id: Optional[str] = Query(None),
    child_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    viewer: Viewer = Depends(get_media_viewer),
) -> dict:
    """Approved movies, filtered on the server.

    A child always gets their own age band and never the titles their parents
    hid; a client-sent ``age`` is ignored for them. A contact or parent in a
    call (``session_id``) gets the filter of the child on that call. The list
    holds details only; nothing in it can be played.
    """
    policies = await access.resolve_policies(db, viewer, session_id, child_id)
    movies = await _visible_titles(
        db, KidSpaceMovie, policies,
        genre_id=genre_id,
        preview_age=age if viewer.kind == "parent" else None,
    )
    return {"movies": [_movie_meta(m) for m in movies[offset:offset + limit]]}


@router.get(
    "/books",
    summary="List books this viewer may see (sign-in required)",
)
async def list_visible_books(
    genre_id: Optional[str] = Query(None),
    age: Optional[int] = Query(None, ge=1, le=18),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session_id: Optional[str] = Query(None),
    child_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    viewer: Viewer = Depends(get_media_viewer),
) -> dict:
    """Approved books, filtered on the server the same way as movies."""
    policies = await access.resolve_policies(db, viewer, session_id, child_id)
    books = await _visible_titles(
        db, KidSpaceBook, policies,
        genre_id=genre_id,
        preview_age=age if viewer.kind == "parent" else None,
    )
    return {"books": [_book_meta(b) for b in books[offset:offset + limit]]}


@router.get(
    "/authors/featured",
    summary="Get featured author (public)",
)
async def get_featured_author(
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Get the current featured author for the KidSpace spotlight."""
    result = await db.execute(
        select(KidSpaceAuthor)
        .where(KidSpaceAuthor.is_featured == True)
        .order_by(desc(KidSpaceAuthor.created_at))
        .limit(1)
    )
    author = result.scalar_one_or_none()

    if not author:
        return {"author": None}

    return {"author": _author_to_dict(author)}


# =============================================================================
# ADMIN ENDPOINTS - Genres
# =============================================================================

@router.post(
    "/admin/genres",
    summary="Create a genre (admin)",
    status_code=status.HTTP_201_CREATED,
)
async def create_genre(
    name: str = Form(...),
    description: Optional[str] = Form(None),
    icon_emoji: Optional[str] = Form(None),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Create a new KidSpace genre."""
    genre = KidSpaceGenre(
        name=name,
        description=description,
        icon_emoji=icon_emoji,
    )
    db.add(genre)
    await db.commit()
    await db.refresh(genre)

    return _genre_to_dict(genre)


@router.get(
    "/admin/genres",
    summary="List all genres (admin)",
)
async def list_genres(
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """List all KidSpace genres."""
    result = await db.execute(
        select(KidSpaceGenre).order_by(KidSpaceGenre.name)
    )
    genres = result.scalars().all()

    return {"genres": [_genre_to_dict(g) for g in genres]}


@router.put(
    "/admin/genres/{genre_id}",
    summary="Update a genre (admin)",
)
async def update_genre(
    genre_id: str,
    name: Optional[str] = Form(None),
    description: Optional[str] = Form(None),
    icon_emoji: Optional[str] = Form(None),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Update a KidSpace genre."""
    result = await db.execute(
        select(KidSpaceGenre).where(KidSpaceGenre.id == genre_id)
    )
    genre = result.scalar_one_or_none()
    if not genre:
        raise HTTPException(status_code=404, detail="Genre not found")

    if name is not None:
        genre.name = name
    if description is not None:
        genre.description = description
    if icon_emoji is not None:
        genre.icon_emoji = icon_emoji

    await db.commit()
    await db.refresh(genre)

    return _genre_to_dict(genre)


@router.delete(
    "/admin/genres/{genre_id}",
    summary="Delete a genre (admin)",
)
async def delete_genre(
    genre_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Delete a KidSpace genre."""
    result = await db.execute(
        select(KidSpaceGenre).where(KidSpaceGenre.id == genre_id)
    )
    genre = result.scalar_one_or_none()
    if not genre:
        raise HTTPException(status_code=404, detail="Genre not found")

    await db.delete(genre)
    await db.commit()

    return {"deleted": True, "id": genre_id}


# =============================================================================
# ADMIN ENDPOINTS - Authors
# =============================================================================

@router.post(
    "/admin/authors",
    summary="Create an author (admin)",
    status_code=status.HTTP_201_CREATED,
)
async def create_author(
    name: str = Form(...),
    bio: Optional[str] = Form(None),
    is_featured: bool = Form(False),
    showcase_book_id: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Create a new KidSpace author with optional photo upload."""
    photo_url = None
    try:
        if photo and photo.filename:
            storage = SupabaseStorageService()
            file_content = await photo.read()
            ext = photo.filename.rsplit(".", 1)[-1] if "." in photo.filename else "jpg"
            path = f"authors/{uuid4()}.{ext}"
            photo_url = await storage.upload_file(
                bucket=KIDSPACE_MEDIA_BUCKET,
                path=path,
                file_content=file_content,
                content_type=photo.content_type or "image/jpeg",
            )
            logger.info(f"Uploaded author photo: {photo_url}")
    except Exception as e:
        logger.error(f"Author photo upload failed: {e}")
        raise HTTPException(status_code=500, detail=f"Photo upload failed: {str(e)}")

    resolved_book_id = showcase_book_id if showcase_book_id and showcase_book_id.strip() else None

    try:
        author = KidSpaceAuthor(
            name=name,
            bio=bio,
            photo_url=photo_url,
            is_featured=is_featured,
            showcase_book_id=resolved_book_id,
        )
        db.add(author)
        await db.commit()
        await db.refresh(author)
    except Exception as e:
        logger.error(f"Author DB insert failed: {e}")
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    return _author_to_dict(author)


@router.get(
    "/admin/authors",
    summary="List all authors (admin)",
)
async def list_authors(
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """List all KidSpace authors."""
    result = await db.execute(
        select(KidSpaceAuthor).order_by(KidSpaceAuthor.name)
    )
    authors = result.scalars().all()

    return {"authors": [_author_to_dict(a) for a in authors]}


@router.put(
    "/admin/authors/{author_id}",
    summary="Update an author (admin)",
)
async def update_author(
    author_id: str,
    name: Optional[str] = Form(None),
    bio: Optional[str] = Form(None),
    is_featured: Optional[bool] = Form(None),
    showcase_book_id: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Update a KidSpace author."""
    result = await db.execute(
        select(KidSpaceAuthor).where(KidSpaceAuthor.id == author_id)
    )
    author = result.scalar_one_or_none()
    if not author:
        raise HTTPException(status_code=404, detail="Author not found")

    if name is not None:
        author.name = name
    if bio is not None:
        author.bio = bio
    if is_featured is not None:
        author.is_featured = is_featured
    if showcase_book_id is not None:
        author.showcase_book_id = showcase_book_id

    if photo and photo.filename:
        storage = SupabaseStorageService()
        file_content = await photo.read()
        ext = photo.filename.rsplit(".", 1)[-1] if "." in photo.filename else "jpg"
        path = f"authors/{uuid4()}.{ext}"
        author.photo_url = await storage.upload_file(
            bucket=KIDSPACE_MEDIA_BUCKET,
            path=path,
            file_content=file_content,
            content_type=photo.content_type or "image/jpeg",
        )

    await db.commit()
    await db.refresh(author)

    return _author_to_dict(author)


@router.delete(
    "/admin/authors/{author_id}",
    summary="Delete an author (admin)",
)
async def delete_author(
    author_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Delete a KidSpace author."""
    result = await db.execute(
        select(KidSpaceAuthor).where(KidSpaceAuthor.id == author_id)
    )
    author = result.scalar_one_or_none()
    if not author:
        raise HTTPException(status_code=404, detail="Author not found")

    await db.delete(author)
    await db.commit()

    return {"deleted": True, "id": author_id}


# =============================================================================
# ADMIN ENDPOINTS - Movies
# =============================================================================

@router.post(
    "/admin/movies",
    summary="Create a movie (admin)",
    status_code=status.HTTP_201_CREATED,
)
async def create_movie(
    title: str = Form(...),
    description: Optional[str] = Form(None),
    duration_minutes: Optional[int] = Form(None),
    age_min: int = Form(3),
    age_max: int = Form(12),
    genre_id: Optional[str] = Form(None),
    genre_name: Optional[str] = Form(None),
    is_featured: bool = Form(False),
    is_visible: bool = Form(True),
    trailer_url: Optional[str] = Form(None),
    video: Optional[UploadFile] = File(None),
    poster: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Create a new KidSpace movie with optional video and poster uploads."""
    movie_id = str(uuid4())

    video_url = None
    poster_url = None

    try:
        storage = SupabaseStorageService()

        if video and video.filename:
            file_content = await video.read()
            ext = video.filename.rsplit(".", 1)[-1] if "." in video.filename else "mp4"
            path = f"movies/{movie_id}/video.{ext}"
            video_url = await storage.upload_file(
                bucket=KIDSPACE_MEDIA_BUCKET,
                path=path,
                file_content=file_content,
                content_type=video.content_type or "video/mp4",
            )
            logger.info(f"Uploaded video for movie {movie_id}: {video_url}")

        if poster and poster.filename:
            file_content = await poster.read()
            ext = poster.filename.rsplit(".", 1)[-1] if "." in poster.filename else "jpg"
            path = f"movies/{movie_id}/poster.{ext}"
            poster_url = await storage.upload_file(
                bucket=KIDSPACE_MEDIA_BUCKET,
                path=path,
                file_content=file_content,
                content_type=poster.content_type or "image/jpeg",
            )
            logger.info(f"Uploaded poster for movie {movie_id}: {poster_url}")

    except Exception as e:
        logger.error(f"File upload failed for movie {movie_id}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"File upload failed: {str(e)}",
        )

    # Don't pass genre_id if it's empty or the genres table doesn't have entries
    resolved_genre_id = genre_id if genre_id and genre_id.strip() else None

    try:
        movie = KidSpaceMovie(
            id=movie_id,
            title=title,
            description=description,
            duration_minutes=duration_minutes,
            age_min=age_min,
            age_max=age_max,
            genre_id=resolved_genre_id,
            poster_url=poster_url,
            video_url=video_url,
            trailer_url=trailer_url,
            is_featured=is_featured,
            is_visible=is_visible,
        )
        db.add(movie)
        await db.commit()
        await db.refresh(movie)
    except Exception as e:
        logger.error(f"DB insert failed for movie {movie_id}: {e}")
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error: {str(e)}",
        )

    return _movie_to_dict(movie)


@router.get(
    "/admin/movies",
    summary="List all movies (admin)",
)
async def list_all_movies(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """List all KidSpace movies (including hidden)."""
    result = await db.execute(
        select(KidSpaceMovie)
        .order_by(desc(KidSpaceMovie.created_at))
        .offset(offset)
        .limit(limit)
    )
    movies = result.scalars().all()

    return {"movies": [_movie_to_dict(m) for m in movies]}


@router.put(
    "/admin/movies/{movie_id}",
    summary="Update a movie (admin)",
)
async def update_movie(
    movie_id: str,
    title: Optional[str] = Form(None),
    description: Optional[str] = Form(None),
    duration_minutes: Optional[int] = Form(None),
    age_min: Optional[int] = Form(None),
    age_max: Optional[int] = Form(None),
    genre_id: Optional[str] = Form(None),
    is_featured: Optional[bool] = Form(None),
    is_visible: Optional[bool] = Form(None),
    trailer_url: Optional[str] = Form(None),
    video: Optional[UploadFile] = File(None),
    poster: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Update a KidSpace movie."""
    result = await db.execute(
        select(KidSpaceMovie).where(KidSpaceMovie.id == movie_id)
    )
    movie = result.scalar_one_or_none()
    if not movie:
        raise HTTPException(status_code=404, detail="Movie not found")

    if title is not None:
        movie.title = title
    if description is not None:
        movie.description = description
    if duration_minutes is not None:
        movie.duration_minutes = duration_minutes
    if age_min is not None:
        movie.age_min = age_min
    if age_max is not None:
        movie.age_max = age_max
    if genre_id is not None:
        movie.genre_id = genre_id
    if is_featured is not None:
        movie.is_featured = is_featured
    if is_visible is not None:
        movie.is_visible = is_visible
    if trailer_url is not None:
        movie.trailer_url = trailer_url

    storage = SupabaseStorageService()

    if video and video.filename:
        file_content = await video.read()
        ext = video.filename.rsplit(".", 1)[-1] if "." in video.filename else "mp4"
        path = f"movies/{movie_id}/video.{ext}"
        movie.video_url = await storage.upload_file(
            bucket=KIDSPACE_MEDIA_BUCKET,
            path=path,
            file_content=file_content,
            content_type=video.content_type or "video/mp4",
        )

    if poster and poster.filename:
        file_content = await poster.read()
        ext = poster.filename.rsplit(".", 1)[-1] if "." in poster.filename else "jpg"
        path = f"movies/{movie_id}/poster.{ext}"
        movie.poster_url = await storage.upload_file(
            bucket=KIDSPACE_MEDIA_BUCKET,
            path=path,
            file_content=file_content,
            content_type=poster.content_type or "image/jpeg",
        )

    await db.commit()
    await db.refresh(movie)

    return _movie_to_dict(movie)


@router.delete(
    "/admin/movies/{movie_id}",
    summary="Delete a movie (admin)",
)
async def delete_movie(
    movie_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Delete a KidSpace movie."""
    result = await db.execute(
        select(KidSpaceMovie).where(KidSpaceMovie.id == movie_id)
    )
    movie = result.scalar_one_or_none()
    if not movie:
        raise HTTPException(status_code=404, detail="Movie not found")

    await db.delete(movie)
    await db.commit()

    return {"deleted": True, "id": movie_id}


# =============================================================================
# ADMIN ENDPOINTS - Books
# =============================================================================

@router.post(
    "/admin/books",
    summary="Create a book (admin)",
    status_code=status.HTTP_201_CREATED,
)
async def create_book(
    title: str = Form(...),
    author_id: Optional[str] = Form(None),
    description: Optional[str] = Form(None),
    page_count: Optional[int] = Form(None),
    age_min: int = Form(3),
    age_max: int = Form(12),
    genre_id: Optional[str] = Form(None),
    is_featured: bool = Form(False),
    is_visible: bool = Form(True),
    pdf: Optional[UploadFile] = File(None),
    cover: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Create a new KidSpace book with optional PDF and cover uploads."""
    book_id = str(uuid4())
    pdf_url = None
    cover_url = None

    try:
        storage = SupabaseStorageService()

        if pdf and pdf.filename:
            file_content = await pdf.read()
            path = f"books/{book_id}/book.pdf"
            pdf_url = await storage.upload_file(
                bucket=KIDSPACE_MEDIA_BUCKET, path=path,
                file_content=file_content, content_type="application/pdf",
            )
            logger.info(f"Uploaded PDF for book {book_id}: {pdf_url}")

        if cover and cover.filename:
            file_content = await cover.read()
            ext = cover.filename.rsplit(".", 1)[-1] if "." in cover.filename else "jpg"
            path = f"books/{book_id}/cover.{ext}"
            cover_url = await storage.upload_file(
                bucket=KIDSPACE_MEDIA_BUCKET, path=path,
                file_content=file_content, content_type=cover.content_type or "image/jpeg",
            )
            logger.info(f"Uploaded cover for book {book_id}: {cover_url}")

    except Exception as e:
        logger.error(f"File upload failed for book {book_id}: {e}")
        raise HTTPException(status_code=500, detail=f"File upload failed: {str(e)}")

    resolved_genre_id = genre_id if genre_id and genre_id.strip() else None
    resolved_author_id = author_id if author_id and author_id.strip() else None

    try:
        book = KidSpaceBook(
            id=book_id, title=title, author_id=resolved_author_id,
            description=description, page_count=page_count,
            age_min=age_min, age_max=age_max, genre_id=resolved_genre_id,
            cover_url=cover_url, pdf_url=pdf_url,
            is_featured=is_featured, is_visible=is_visible,
        )
        db.add(book)
        await db.commit()
        await db.refresh(book)
    except Exception as e:
        logger.error(f"DB insert failed for book {book_id}: {e}")
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    return _book_to_dict(book)


@router.get(
    "/admin/books",
    summary="List all books (admin)",
)
async def list_all_books(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """List all KidSpace books (including hidden)."""
    result = await db.execute(
        select(KidSpaceBook)
        .order_by(desc(KidSpaceBook.created_at))
        .offset(offset)
        .limit(limit)
    )
    books = result.scalars().all()

    return {"books": [_book_to_dict(b) for b in books]}


@router.put(
    "/admin/books/{book_id}",
    summary="Update a book (admin)",
)
async def update_book(
    book_id: str,
    title: Optional[str] = Form(None),
    author_id: Optional[str] = Form(None),
    description: Optional[str] = Form(None),
    page_count: Optional[int] = Form(None),
    age_min: Optional[int] = Form(None),
    age_max: Optional[int] = Form(None),
    genre_id: Optional[str] = Form(None),
    is_featured: Optional[bool] = Form(None),
    is_visible: Optional[bool] = Form(None),
    pdf: Optional[UploadFile] = File(None),
    cover: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Update a KidSpace book."""
    result = await db.execute(
        select(KidSpaceBook).where(KidSpaceBook.id == book_id)
    )
    book = result.scalar_one_or_none()
    if not book:
        raise HTTPException(status_code=404, detail="Book not found")

    if title is not None:
        book.title = title
    if author_id is not None:
        book.author_id = author_id
    if description is not None:
        book.description = description
    if page_count is not None:
        book.page_count = page_count
    if age_min is not None:
        book.age_min = age_min
    if age_max is not None:
        book.age_max = age_max
    if genre_id is not None:
        book.genre_id = genre_id
    if is_featured is not None:
        book.is_featured = is_featured
    if is_visible is not None:
        book.is_visible = is_visible

    storage = SupabaseStorageService()

    if pdf and pdf.filename:
        file_content = await pdf.read()
        path = f"books/{book_id}/book.pdf"
        book.pdf_url = await storage.upload_file(
            bucket=KIDSPACE_MEDIA_BUCKET,
            path=path,
            file_content=file_content,
            content_type="application/pdf",
        )

    if cover and cover.filename:
        file_content = await cover.read()
        ext = cover.filename.rsplit(".", 1)[-1] if "." in cover.filename else "jpg"
        path = f"books/{book_id}/cover.{ext}"
        book.cover_url = await storage.upload_file(
            bucket=KIDSPACE_MEDIA_BUCKET,
            path=path,
            file_content=file_content,
            content_type=cover.content_type or "image/jpeg",
        )

    await db.commit()
    await db.refresh(book)

    return _book_to_dict(book)


@router.delete(
    "/admin/books/{book_id}",
    summary="Delete a book (admin)",
)
async def delete_book(
    book_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Delete a KidSpace book."""
    result = await db.execute(
        select(KidSpaceBook).where(KidSpaceBook.id == book_id)
    )
    book = result.scalar_one_or_none()
    if not book:
        raise HTTPException(status_code=404, detail="Book not found")

    await db.delete(book)
    await db.commit()

    return {"deleted": True, "id": book_id}


# =============================================================================
# CONTENT APPROVAL ENDPOINTS
# =============================================================================

@router.post(
    "/admin/movies/{movie_id}/approve",
    summary="Approve a movie for child viewing (admin)",
)
async def approve_movie(
    movie_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Approve a movie so it becomes visible to children."""
    result = await db.execute(
        select(KidSpaceMovie).where(KidSpaceMovie.id == movie_id)
    )
    movie = result.scalar_one_or_none()
    if not movie:
        raise HTTPException(status_code=404, detail="Movie not found")

    movie.is_approved = True
    await db.commit()
    return {"approved": True, "id": movie_id, "title": movie.title}


@router.post(
    "/admin/books/{book_id}/approve",
    summary="Approve a book for child viewing (admin)",
)
async def approve_book(
    book_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(get_current_admin_user),
) -> dict:
    """Approve a book so it becomes visible to children."""
    result = await db.execute(
        select(KidSpaceBook).where(KidSpaceBook.id == book_id)
    )
    book = result.scalar_one_or_none()
    if not book:
        raise HTTPException(status_code=404, detail="Book not found")

    book.is_approved = True
    await db.commit()
    return {"approved": True, "id": book_id, "title": book.title}


# =============================================================================
# UNIFIED THEATER CONTENT ENDPOINT
# =============================================================================

@router.get(
    "/theater/content",
    summary="List Watch Together content this viewer may see (sign-in required)",
)
async def list_theater_content(
    category: Optional[str] = Query(None),
    content_type: Optional[str] = Query(None, pattern=r"^(video|story|all)$"),
    search: Optional[str] = Query(None),
    age: Optional[int] = Query(None, ge=1, le=18),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session_id: Optional[str] = Query(None),
    child_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    viewer: Viewer = Depends(get_media_viewer),
) -> dict:
    """
    Movies and books in one list, filtered on the server like ``/movies``.

    Items carry an id and details only. To play one, send its ``kind`` and
    ``id`` to ``POST /kidspace/playback/start``.
    """
    policies = await access.resolve_policies(db, viewer, session_id, child_id)
    preview_age = age if viewer.kind == "parent" else None
    items = []

    if content_type != "story":
        for movie in await _visible_titles(
            db, KidSpaceMovie, policies, search=search, preview_age=preview_age
        ):
            items.append({
                "id": movie.id,
                "kind": access.KIND_MOVIE,
                "title": movie.title,
                "description": movie.description or "",
                "thumbnail_url": movie.poster_url or "",
                "content_type": "video",
                "category": "fun",  # Could map from genre
                "duration_seconds": (movie.duration_minutes or 0) * 60,
                "age_rating": f"{movie.age_min}-{movie.age_max}",
                "is_approved": movie.is_approved,
                "created_at": movie.created_at.isoformat() if movie.created_at else "",
            })

    if content_type != "video":
        for book in await _visible_titles(
            db, KidSpaceBook, policies, search=search, preview_age=preview_age
        ):
            items.append({
                "id": book.id,
                "kind": access.KIND_BOOK,
                "title": book.title,
                "description": book.description or "",
                "thumbnail_url": book.cover_url or "",
                "content_type": "story",
                "category": "stories",
                "duration_seconds": (book.page_count or 0) * 60,  # Estimate reading time
                "age_rating": f"{book.age_min}-{book.age_max}",
                "is_approved": book.is_approved,
                "created_at": book.created_at.isoformat() if book.created_at else "",
            })

    total = len(items)
    return {"items": items[offset:offset + limit], "total": total}


# =============================================================================
# PLAYBACK (grants)
# =============================================================================
# The only way to get something playable. No endpoint here accepts a video
# address from a client, and none returns one that was not checked first.

_UNAVAILABLE = "This title isn't available."
_TIME_UP = "Time's up for today."
# Movie bytes go out in slices this size, so each slice is a fresh check.
_MEDIA_SLICE_BYTES = 8 * 1024 * 1024


class PlaybackStartIn(BaseModel):
    kind: str = Field(..., pattern=r"^(movie|book)$")
    id: str = Field(..., min_length=1, max_length=64)
    # A call's session id: a contact or parent then gets that child's limits.
    session_id: Optional[str] = Field(None, max_length=64)
    child_id: Optional[str] = Field(None, max_length=64)


class PlaybackRenewIn(BaseModel):
    grant: str = Field(..., min_length=1, max_length=4096)


async def _load_title(db: AsyncSession, kind: str, title_id: str):
    model = KidSpaceMovie if kind == access.KIND_MOVIE else KidSpaceBook
    return (await db.execute(select(model).where(model.id == title_id))).scalar_one_or_none()


async def _check_title(db: AsyncSession, viewer: Viewer, policies: List[ChildPolicy],
                       kind: str, title_id: str):
    """Approved and visible, right age band, not hidden. Refuses otherwise."""
    title = await _load_title(db, kind, title_id)
    reason = access.refusal_reason(title, policies)
    if reason:
        # Recorded so a refused attempt leaves a trace for safety review.
        logger.warning(
            "kidspace playback refused: reason=%s viewer=%s:%s %s=%s",
            reason, viewer.kind, viewer.subject_id, kind, title_id,
        )
        raise access.refuse(404 if reason == "not_available" else 403, reason, _UNAVAILABLE)
    return title


async def _spend_minute(db: AsyncSession, viewer: Viewer) -> Optional[access.Usage]:
    """Screen time for a child: refuse when today's time is used up, otherwise
    count the minute this grant covers. Each grant is paid for when it is
    issued, so a player that stops reporting simply runs out of grants."""
    if viewer.kind != "child":
        return None
    usage = await access.usage_for(db, viewer.child_id, viewer.family_file_id)
    if usage.locked:
        raise access.refuse(403, "time_up", _TIME_UP)
    await access.count_minute(db, viewer.child_id)
    return await access.usage_for(db, viewer.child_id, viewer.family_file_id)


async def _record_child_activity(db: AsyncSession, viewer: Viewer, kind: str, title) -> None:
    """Per-child history for parents (PAR-04): title id and times only."""
    if viewer.kind != "child" or not viewer.child_id:
        return
    from app.services import kidspace_activity

    try:
        await kidspace_activity.record(
            db, child_id=viewer.child_id, family_file_id=viewer.family_file_id,
            kind=kind, title_id=str(title.id),
        )
    except Exception:  # never stop a film over the history (record uses a savepoint)
        logger.exception("kidspace activity: could not record %s %s", kind, title.id)


def _source_url(kind: str, title) -> Optional[str]:
    url = (title.video_url if kind == access.KIND_MOVIE else title.pdf_url) or ""
    return url if url.lower().startswith(("https://", "http://")) else None


def _grant_response(viewer: Viewer, policies: List[ChildPolicy], kind: str, title,
                    usage: Optional[access.Usage], *, media_token: Optional[str] = None) -> dict:
    grant = access.issue_grant(viewer, policies, kind, str(title.id))
    out = {
        "grant": grant,
        "expires_in": access.GRANT_TTL_SECONDS,
        "renew_after": access.RENEW_AFTER_SECONDS,
        "expires_at": (
            datetime.utcnow() + timedelta(seconds=access.GRANT_TTL_SECONDS)
        ).isoformat() + "Z",
        "kind": kind,
        "id": str(title.id),
        "title": title.title,
        "usage": _usage_out(usage).model_dump() if usage else None,
    }
    if media_token is None:
        return out  # a renewal: same stream, new grant

    is_mux = (
        kind == access.KIND_MOVIE
        and getattr(title, "playback_provider", "direct") == "mux"
        and title.mux_playback_id
    )
    if is_mux:
        ttl = access.MUX_TOKEN_MAX_SECONDS
        if usage and usage.limit_minutes is not None:
            # Bound to what is left of today's time (plus the minute just counted).
            ttl = min(ttl, ((usage.remaining_minutes or 0) + 1) * 60)
        out["playback"] = {
            "provider": "mux",
            "mux_playback_id": title.mux_playback_id,
            # None until MUX_SIGNING_KEY_ID / MUX_SIGNING_PRIVATE_KEY are set.
            "mux_token": access.sign_mux_playback_token(title.mux_playback_id, ttl),
        }
    else:
        if _source_url(kind, title) is None:
            raise access.refuse(404, "not_available", _UNAVAILABLE)
        out["playback"] = {
            "provider": "pdf" if kind == access.KIND_BOOK else "direct",
            # Relative to the API origin. The token is checked on every request.
            "media_path": f"/api/v1/kidspace/playback/media/{media_token}",
        }
    return out


@router.post(
    "/playback/start",
    summary="Start watching or reading: checks limits, returns a short-lived grant",
)
async def playback_start(
    body: PlaybackStartIn,
    db: AsyncSession = Depends(get_db),
    viewer: Viewer = Depends(get_media_viewer),
) -> dict:
    """Checks, in order: the title is approved and visible, it suits the
    child's age band, the parents have not hidden it, and (for a child) there
    is screen time left today. Only then is anything playable returned."""
    policies = await access.resolve_policies(db, viewer, body.session_id, body.child_id)
    title = await _check_title(db, viewer, policies, body.kind, body.id)
    if _source_url(body.kind, title) is None and not (
        body.kind == access.KIND_MOVIE and title.mux_playback_id
    ):
        raise access.refuse(404, "not_available", _UNAVAILABLE)
    usage = await _spend_minute(db, viewer)
    await _record_child_activity(db, viewer, body.kind, title)
    media_token = access.issue_media_token(viewer, policies, body.kind, str(title.id))
    return _grant_response(viewer, policies, body.kind, title, usage, media_token=media_token)


@router.post(
    "/playback/renew",
    summary="Keep watching: re-checks limits and returns a fresh grant",
)
async def playback_renew(
    body: PlaybackRenewIn,
    db: AsyncSession = Depends(get_db),
    viewer: Viewer = Depends(get_media_viewer),
) -> dict:
    """An expired grant cannot be renewed; the player has to start again,
    which runs every check. A renewal is refused when the title was hidden or
    withdrawn in the meantime, or when today's screen time is used up."""
    claims = access.read_grant(body.grant, access.GRANT_TYPE)
    if claims.get("vk") != viewer.kind or claims.get("vid") != viewer.subject_id:
        raise access.refuse(401, "grant_invalid", "This playback grant is not valid")
    if viewer.kind == "child":
        # The sign-in, not the grant, says whose limits apply.
        policies = await access.resolve_policies(db, viewer)
    else:
        policies = await access.policies_from_claims(db, claims)
    title = await _check_title(db, viewer, policies, claims["k"], claims["tid"])
    usage = await _spend_minute(db, viewer)
    await _record_child_activity(db, viewer, claims["k"], title)
    return _grant_response(viewer, policies, claims["k"], title, usage)


def _clamp_range(range_header: Optional[str], cap: int) -> str:
    """Turn any byte range into one of at most ``cap`` bytes."""
    start, end = 0, None
    if range_header and range_header.strip().lower().startswith("bytes="):
        spec = range_header.strip()[6:].split(",")[0].strip()
        first, _, last = spec.partition("-")
        if first.isdigit():
            start = int(first)
            end = int(last) if last.isdigit() else None
        elif last.isdigit():
            return f"bytes=-{min(int(last), cap)}"
    limit = start + cap - 1
    return f"bytes={start}-{limit if end is None else min(end, limit)}"


@router.get(
    "/playback/media/{token}",
    summary="Stream a granted movie or book (token checked on every request)",
)
async def playback_media(
    token: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Serves the file behind a grant. The address is never given to the
    client; every request re-checks the title, the hidden list, the age band
    and, for a child, that screen time is left and the player is still
    renewing. When any check fails the stream stops."""
    import httpx

    claims = access.read_grant(token, access.MEDIA_TYPE)
    viewer = access.viewer_from_claims(claims)
    policies = await access.policies_from_claims(db, claims)
    kind = claims["k"]
    title = await _check_title(db, viewer, policies, kind, claims["tid"])

    if viewer.kind == "child":
        usage = await access.usage_for(db, viewer.child_id, viewer.family_file_id)
        over = usage.limit_minutes is not None and usage.used_minutes > usage.limit_minutes
        issued = datetime.utcfromtimestamp(int(claims.get("iat") or 0))
        last_seen = max(issued, usage.last_heartbeat_at or issued)
        idle = (datetime.utcnow() - last_seen).total_seconds()
        if over or idle > access.LIVENESS_SECONDS:
            if usage.locked:
                raise access.refuse(403, "time_up", _TIME_UP)
            raise access.refuse(403, "grant_expired", "This playback grant has expired")

    url = _source_url(kind, title)
    if url is None:
        raise access.refuse(404, "not_available", _UNAVAILABLE)
    # Checks are done: hand the connection back before a long stream.
    await db.close()

    headers = {}
    range_header = request.headers.get("range")
    if kind == access.KIND_MOVIE:
        headers["Range"] = _clamp_range(range_header, _MEDIA_SLICE_BYTES)
    elif range_header:
        headers["Range"] = range_header

    client = httpx.AsyncClient(
        timeout=httpx.Timeout(10.0, read=30.0), follow_redirects=True
    )
    try:
        upstream = await client.send(client.build_request("GET", url, headers=headers), stream=True)
    except Exception as exc:
        await client.aclose()
        logger.error("kidspace media fetch failed for %s %s: %s", kind, claims["tid"], exc)
        raise access.refuse(502, "unavailable", "We couldn't open this right now.") from exc
    if upstream.status_code >= 400:
        status_code = upstream.status_code
        await upstream.aclose()
        await client.aclose()
        if status_code == 416:
            raise HTTPException(status_code=416, detail="Range not satisfiable")
        raise access.refuse(502, "unavailable", "We couldn't open this right now.")

    async def body():
        try:
            async for chunk in upstream.aiter_bytes(64 * 1024):
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    out_headers = {"Cache-Control": "private, no-store", "Accept-Ranges": "bytes"}
    for name in ("content-range", "content-length"):
        if upstream.headers.get(name):
            out_headers[name] = upstream.headers[name]
    default_type = "application/pdf" if kind == access.KIND_BOOK else "video/mp4"
    return StreamingResponse(
        body(),
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type") or default_type,
        headers=out_headers,
    )


# =============================================================================
# ANALYTICS ENDPOINTS
# =============================================================================

@router.post(
    "/movies/{movie_id}/view",
    summary="Record a movie view",
)
async def record_movie_view(
    movie_id: str,
    minutes_watched: int = Query(0, ge=0, le=600),
    db: AsyncSession = Depends(get_db),
    viewer: Viewer = Depends(get_media_viewer),
) -> dict:
    """Increment view count and total minutes watched for a movie."""
    result = await db.execute(
        select(KidSpaceMovie).where(KidSpaceMovie.id == movie_id)
    )
    movie = result.scalar_one_or_none()
    if not movie:
        raise HTTPException(status_code=404, detail="Movie not found")

    movie.view_count += 1
    movie.total_minutes_watched += minutes_watched
    await db.commit()

    return {"view_count": movie.view_count, "total_minutes_watched": movie.total_minutes_watched}


@router.post(
    "/books/{book_id}/read",
    summary="Record a book read",
)
async def record_book_read(
    book_id: str,
    pages_turned: int = Query(0, ge=0, le=2000),
    db: AsyncSession = Depends(get_db),
    viewer: Viewer = Depends(get_media_viewer),
) -> dict:
    """Increment read count and total pages turned for a book."""
    result = await db.execute(
        select(KidSpaceBook).where(KidSpaceBook.id == book_id)
    )
    book = result.scalar_one_or_none()
    if not book:
        raise HTTPException(status_code=404, detail="Book not found")

    book.read_count += 1
    book.total_pages_turned += pages_turned
    await db.commit()

    return {"read_count": book.read_count, "total_pages_turned": book.total_pages_turned}
