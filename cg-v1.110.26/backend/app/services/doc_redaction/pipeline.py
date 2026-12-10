"""De-identify court documents before they go to the AI, and undo it afterwards.

    result = redact_documents([(pdf_bytes, "application/pdf")], known)
    parts = result.documents[0].content_parts()      # pseudonymised text + redacted page images
    result.guard(parts)                              # fail-closed check of the final payload
    answer = <call the model>
    data, review = result.rehydrate(answer_json)     # real values back, in memory

Fail closed: any DocRedactionError means nothing may be sent.
"""
from __future__ import annotations

import base64
import io
import logging
import threading
from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from . import pages as pg
from .context import context_hits
from .known import KnownMatchers
from .labels import LabelMap, role_rank
from .model import (DocRedactionError, Hit, KnownEntities, Page, Rect, UnreadableDocumentError,
                    build_page, plain_page)
from .outbound import _literal_regex, assert_clean
from .patterns import pattern_hits
from .rehydrate import rehydrate

logger = logging.getLogger(__name__)

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
IMAGE_MIMES = ("image/jpeg", "image/png", "image/webp")
_LAYER_RANK = {"known": 0, "fuzzy": 0, "context": 1, "propagated": 2, "pattern": 3, "illegible": 4}


@dataclass
class RedactedDocument:
    page_texts: List[str] = field(default_factory=list)   # pseudonymised, one per page
    images: List[bytes] = field(default_factory=list)     # redacted PNG per page (none for Word)
    page_kinds: List[str] = field(default_factory=list)   # text | ocr | plain

    def text(self, limit: int = 40000) -> str:
        return "\n\n".join(t for t in self.page_texts if t.strip())[:limit]

    def image_parts(self) -> List[dict]:
        return [{"type": "image", "source": {"type": "base64", "media_type": "image/png",
                                              "data": base64.standard_b64encode(b).decode("ascii")}}
                for b in self.images]

    def content_parts(self, heading: str = "De-identified text of the document:") -> List[dict]:
        parts: List[dict] = []
        text = self.text()
        if text.strip():
            parts.append({"type": "text", "text": heading + "\n" + text})
        parts.extend(self.image_parts())
        return parts


@dataclass
class RedactionResult:
    documents: List[RedactedDocument]
    labels: LabelMap
    matchers: KnownMatchers
    stats: Counter = field(default_factory=Counter)  # spans by type: safe to log

    def rehydrate(self, data: Any) -> Tuple[Any, List[str]]:
        return rehydrate(data, self.labels)

    def guard(self, parts: Iterable[Any]) -> None:
        """Check the final outbound payload. Text parts are scanned for every
        known value and pattern; image parts must be ones this result produced."""
        allowed = {base64.standard_b64encode(b).decode("ascii") for d in self.documents for b in d.images}
        texts: List[str] = []
        for p in parts:
            if isinstance(p, str):
                texts.append(p)
            elif isinstance(p, dict) and p.get("type") == "text":
                texts.append(p.get("text") or "")
            elif isinstance(p, dict) and p.get("type") == "image":
                if (p.get("source") or {}).get("data") not in allowed:
                    raise DocRedactionError("unredacted_image_in_payload")
            else:  # raw PDFs ("document" blocks) or anything else: never
                raise DocRedactionError("unexpected_part_in_payload")
        assert_clean(texts, self.matchers, self.labels, stage="payload")

    def __repr__(self) -> str:
        return f"<RedactionResult docs={len(self.documents)} stats={dict(self.stats)}>"


def _whole_name_token(norm: str, s: int, e: int) -> Tuple[int, int]:
    """When part of a hyphenated / apostrophised name matched, cover the whole
    word: "Rourke" in O'Rourke, "Nwosu" in Delacroix-Nwosu. A possessive 's is left."""
    n = len(norm)
    while e + 1 < n and norm[e] in "'-" and norm[e + 1].isalpha():
        j = e + 1
        while j < n and norm[j].isalpha():
            j += 1
        if norm[e] == "'" and norm[e + 1:j].lower() == "s":
            break
        e = j
    while s >= 2 and norm[s - 1] in "'-" and norm[s - 2].isalpha():
        j = s - 1
        while j > 0 and norm[j - 1].isalpha():
            j -= 1
        s = j
    return s, e


def _widen_names(page: Page, hits: List[Hit]) -> None:
    for h in hits:
        if h.kind in ("PERSON", "SURNAME"):
            h.start, h.end = _whole_name_token(page.norm, h.start, h.end)


def _cluster(hits: List[Hit]) -> List[Tuple[Hit, List[Hit], int, int]]:
    """Merge overlapping hits on one page. Returns (winner, members, start, end);
    the covered span is the union, the label comes from the winner."""
    out: List[Tuple[Hit, List[Hit], int, int]] = []
    group: List[Hit] = []
    g_end = -1
    g_start = 0
    for h in sorted(hits, key=lambda x: (x.start, -x.end)):
        if group and h.start < g_end:
            group.append(h)
            g_end = max(g_end, h.end)
            continue
        if group:
            out.append((_winner(group), group, g_start, g_end))
        group, g_start, g_end = [h], h.start, h.end
    if group:
        out.append((_winner(group), group, g_start, g_end))
    return out


def _winner(group: List[Hit]) -> Hit:
    return max(group, key=lambda h: (bool(h.label), h.length, -_LAYER_RANK.get(h.layer, 9), -role_rank(h), -h.start))


def _docx_pages(content: bytes) -> List[Page]:
    try:
        from docx import Document

        text = "\n".join(p.text for p in Document(io.BytesIO(content)).paragraphs)
    except Exception as exc:
        raise UnreadableDocumentError("docx_unreadable") from exc
    if not text.strip():
        raise UnreadableDocumentError("docx_empty")
    return [plain_page(0, text)]


# PyMuPDF is not safe to use from several threads at once, and callers run
# this through asyncio.to_thread: one redaction at a time per process.
_LOCK = threading.Lock()


def redact_documents(docs: Sequence[Tuple[bytes, str]], known: Optional[KnownEntities] = None, *,
                     max_pages: int = 20) -> RedactionResult:
    """De-identify one or more documents with one shared label map (the same
    real value gets the same label across pages and across documents).

    Raises DocRedactionError (UnreadableDocumentError, OcrUnavailableError,
    OutboundLeakError): the caller must then send nothing. CPU-bound: call it
    through ``asyncio.to_thread`` from async code."""
    with _LOCK:
        return _redact_documents(docs, known, max_pages=max_pages)


def _redact_documents(docs: Sequence[Tuple[bytes, str]], known: Optional[KnownEntities], *,
                      max_pages: int) -> RedactionResult:
    matchers = KnownMatchers(known)
    labels = LabelMap(known, matchers)
    stats: Counter = Counter()

    # 1. text + word boxes for every page (text layer, or local OCR for scans)
    pdfs: List[Any] = []
    doc_pages: List[List[Page]] = []
    try:
        for content, mime in docs:
            if mime == DOCX:
                pdfs.append(None)
                doc_pages.append(_docx_pages(content))
                continue
            if mime != PDF and mime not in IMAGE_MIMES:
                raise ValueError(f"Unsupported file type: {mime}")
            pdf = pg.open_as_pdf(content, mime)
            pdfs.append(pdf)
            if pdf.page_count > max_pages:
                pdf.delete_pages(from_page=max_pages, to_page=pdf.page_count - 1)
            plist: List[Page] = []
            for i, page in enumerate(pdf):
                words = pg.text_words(page)
                kind = "text"
                if pg.is_scan(page, words):
                    words, kind = pg.ocr_words(page), "ocr"
                plist.append(build_page(i, words, kind, page.rect.width, page.rect.height))
            doc_pages.append(plist)

        # 2. detection: known values, patterns, context
        per_page: Dict[Tuple[int, int], List[Hit]] = {}
        for di, plist in enumerate(doc_pages):
            for page in plist:
                hits = matchers.find(page, di) + pattern_hits(page, di) + context_hits(page, di)
                if page.kind == "ocr":
                    for wi, w in enumerate(page.words):
                        if pg.is_garbage_word(w):
                            s = page.starts[wi]
                            hits.append(Hit(di, page.index, s, s + len(w.text), "ILLEGIBLE", "illegible",
                                            label="ILLEGIBLE"))
                for h in hits:
                    if h.layer == "context" and h.kind == "PERSON" and h.role in ("petitioner", "respondent"):
                        person = matchers.person_for(page.norm[h.start:h.end])
                        if person is not None:
                            labels.hint_role(person, h.role)
                _widen_names(page, hits)
                per_page[(di, page.index)] = hits

        def label_all() -> Dict[Tuple[int, int], List[Tuple[Hit, int, int]]]:
            clustered: Dict[Tuple[int, int], List[Tuple[Hit, int, int]]] = {}
            todo: List[Tuple[Hit, List[Hit], Page]] = []
            for (di, pi), hits in per_page.items():
                page = doc_pages[di][pi]
                spans = []
                for win, members, s, e in _cluster(hits):
                    spans.append((win, s, e))
                    todo.append((win, members, page))
                clustered[(di, pi)] = spans
            for win, members, page in sorted(todo, key=lambda t: (role_rank(t[0]), t[0].doc, t[0].page, t[0].start)):
                if win.kind != "ILLEGIBLE":
                    labels.assign(win, page.text[win.start:win.end].strip())
                for mbr in members:
                    if not mbr.label:
                        mbr.label = win.label
            return clustered

        label_all()
        # 3. propagation, repeated until nothing new is learned: every other
        #    mention of each person found by context (any of their name words),
        #    and of every value already in the map (same value -> same label)
        seen_rx: set = set()
        spans_by_page = {}
        for _round in range(4):
            fresh: List[Tuple[Any, str, str, Optional[str]]] = []
            for m, label in labels.propagation_matchers():
                fresh.append((m.regex, m.kind, label, m.role))
            for e in list(labels.entries.values()):
                for sfc in e.surfaces:
                    rx = _literal_regex(e.kind, sfc)
                    if rx is not None:
                        fresh.append((rx, e.kind, e.label, None))
            fresh = [f for f in fresh if (f[0].pattern, f[2]) not in seen_rx]
            if not fresh and spans_by_page:
                break
            seen_rx.update((f[0].pattern, f[2]) for f in fresh)
            for (di, pi), hits in per_page.items():
                page = doc_pages[di][pi]
                for rx, kind, label, role in fresh:
                    for mt in rx.finditer(page.norm):
                        hits.append(Hit(di, pi, mt.start(), mt.end(), kind, "propagated", role=role, label=label))
                _widen_names(page, hits)
            spans_by_page = label_all()

        # 4. pseudonymised text
        result_docs: List[RedactedDocument] = []
        outbound_texts: List[str] = []
        residual_texts: List[str] = []
        for di, plist in enumerate(doc_pages):
            rd = RedactedDocument()
            pdf = pdfs[di]
            for page in plist:
                spans = sorted(spans_by_page.get((di, page.index), []), key=lambda t: t[1])
                out, pos = [], 0
                for win, s, e in spans:
                    out.append(page.text[pos:s])
                    out.append(f"[{win.label}]")
                    pos = e
                    stats[win.kind] += 1
                out.append(page.text[pos:])
                text = "".join(out).replace("\t", "   ")
                rd.page_texts.append(text)
                rd.page_kinds.append(page.kind)
                outbound_texts.append(text)

                # 5. redacted page image
                if pdf is None:
                    continue
                fpage = pdf[page.index]
                boxes: List[Tuple[Rect, str]] = []
                for win, s, e in spans:
                    for r in page.rects_in(s, e):
                        boxes.append((r, "" if win.kind == "ILLEGIBLE" else win.label))
                read = [w.rect for w in page.words if w.rect]
                regions, unread_share, has_ink = pg.unread_ink(fpage, read)
                if page.kind == "ocr":
                    pg.check_ocr_quality(page.words, unread_share, has_ink)
                stats["UNREAD_REGION"] += len(regions)
                rects = [b[0] for b in boxes] + regions
                pg.black_out(fpage, rects)
                if not pg.boxes_are_black(fpage, rects):
                    raise DocRedactionError("box_not_drawn")
                if page.kind == "text":
                    left = build_page(page.index, pg.text_words(fpage), "text")
                    residual_texts.append(left.text)
                pg.stamp_labels(fpage, boxes)
                rd.images.append(pg.render_png(fpage))
            result_docs.append(rd)

        # 6. fail-closed checks before anything can be sent
        assert_clean(outbound_texts, matchers, labels, stage="text")
        assert_clean(residual_texts, matchers, labels, patterns=False, stage="redacted_pdf")
    finally:
        for pdf in pdfs:
            if pdf is not None:
                pdf.close()

    logger.info("doc_redaction: %d document(s), %d page(s), spans by type: %s",
                len(result_docs), sum(len(d.page_texts) for d in result_docs), dict(stats))
    return RedactionResult(documents=result_docs, labels=labels, matchers=matchers, stats=stats)
