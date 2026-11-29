"""KidSpace library draft: file checks and the seed scripts' --from-draft loader."""

import json
import os
import sys

import pytest

SCRIPTS = os.path.join(os.path.dirname(__file__), "..", "..", "scripts")
sys.path.insert(0, os.path.abspath(SCRIPTS))

import kidspace_draft as kd  # noqa: E402

REQUIRED = {"id", "title", "type", "source_url", "licence", "licence_url", "attribution",
            "age_band", "length", "description", "advisories", "licence_verified", "status"}


def _draft():
    with open(kd.DEFAULT_DRAFT_PATH, encoding="utf-8") as fh:
        return json.load(fh)


def test_draft_file_shape():
    doc = _draft()
    entries = doc["entries"]
    assert 50 <= sum(e["type"] == "video" for e in entries) <= 70
    assert 70 <= sum(e["type"] == "book" for e in entries) <= 90
    ids = [e["id"] for e in entries]
    assert len(ids) == len(set(ids))
    for e in entries:
        assert REQUIRED <= set(e), e.get("id")
        assert e["type"] in ("book", "video")
        assert e["age_band"] in kd.AGE_BANDS
        # Nothing goes live from the draft itself.
        assert e["status"] == "draft"
        # No non-commercial or no-derivatives licences in the library.
        assert "NC" not in e["licence"] and "ND" not in e["licence"], e["title"]
        assert e["attribution"].strip()


def test_versionless_cc_by_titles_are_unverified():
    for e in _draft()["entries"]:
        if "version not stated" in e["licence"]:
            assert e["licence_verified"] is False
            assert e["licence_note"]


def test_excluded_lists_non_commercial_titles():
    excluded = _draft()["excluded"]
    nc = {e["title"] for e in excluded if "NC" in e["licence"]}
    assert {"Breakfast", "Hair", "Houses", "Andiswa soccer star"} <= nc


def _write(tmp_path, entries):
    p = tmp_path / "draft.json"
    p.write_text(json.dumps({"entries": entries}), encoding="utf-8")
    return str(p)


def _entry(**kw):
    base = {
        "id": "x-1", "title": "A Book", "type": "book", "source": "African Storybook",
        "source_url": "https://example.org/b", "file_url": "https://example.org/b.pdf",
        "licence": "CC BY 4.0", "licence_url": "https://creativecommons.org/licenses/by/4.0/",
        "attribution": "A Book Author - Sam Writer Illustration - Lee Artist",
        "age_band": "3-5", "length": {"pages": 8}, "description": "One line.",
        "advisories": [], "licence_verified": True, "status": "approved",
    }
    base.update(kw)
    return base


def test_only_approved_and_verified_entries_load(tmp_path):
    path = _write(tmp_path, [
        _entry(id="a", title="Approved"),
        _entry(id="b", title="Draft", status="draft"),
        _entry(id="c", title="Rejected", status="rejected"),
        _entry(id="d", title="Unverified", licence_verified=False),
        _entry(id="e", title="No file", file_url=None),
        _entry(id="f", title="A video", type="video", length={"minutes": 2.4}),
    ])
    books = kd.load_approved("book", path=path)
    assert [b.title for b in books] == ["Approved"]
    assert (books[0].age_min, books[0].age_max) == (3, 5)
    assert "Credit: A Book Author" in books[0].description_with_credit
    videos = kd.load_approved("video", path=path)
    assert [v.title for v in videos] == ["A video"]


def test_approved_only_is_required(tmp_path):
    with pytest.raises(kd.DraftError):
        kd.load_approved("book", path=_write(tmp_path, [_entry()]), approved_only=False)


def test_bad_age_band_is_rejected(tmp_path):
    with pytest.raises(kd.DraftError):
        kd.load_approved("book", path=_write(tmp_path, [_entry(age_band="0-2")]))


def test_shipped_draft_imports_nothing_until_approved():
    assert kd.load_approved("book") == []
    assert kd.load_approved("video") == []


def test_seed_scripts_build_catalogs_from_draft(tmp_path):
    import seed_kidspace_books as books
    import seed_kidspace_media as media

    path = _write(tmp_path, [
        _entry(id="asb-1", title="Hide and Seek?"),
        _entry(id="nasa-1", title="Moon Phases", type="video", source="NASA",
               file_url="https://example.org/v.mp4", poster_url="https://example.org/t.jpg",
               length={"minutes": 4.3}, age_band="6-8"),
    ])
    [b] = books.catalog_from_draft(path)
    assert b.source_pdf_url == "https://example.org/b.pdf"
    assert b.author_name == "Sam Writer"
    assert b.storage_key == "pdfs/hide-and-seek.pdf"
    assert b.cover_url is None
    [v] = media.catalog_from_draft(path)
    assert v.source_url == "https://example.org/v.mp4"
    assert v.poster_url == "https://example.org/t.jpg"
    assert (v.duration_minutes, v.age_min, v.genre_name) == (4, 6, "Science")
    # The original CATALOG entries keep their Archive.org URLs and storage keys.
    assert books.CATALOG[0].storage_key == "pdfs/alices-adventures-in-wonderland.pdf"
    assert media.CATALOG[0].source_url.startswith("https://archive.org/download/")


def test_from_draft_flag_requires_approved_only():
    import seed_kidspace_books as books

    with pytest.raises(SystemExit):
        books._parse_args(["--from-draft"])
    assert books._parse_args(["--from-draft", "--approved-only"]).from_draft
