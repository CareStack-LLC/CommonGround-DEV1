"""Pages in, words out; redaction boxes in, page images out. All local (PyMuPDF,
Pillow, and Tesseract through PyMuPDF for scans). Nothing here uses the network."""
from __future__ import annotations

import glob
import io
import os
import re
from typing import List, Optional, Sequence, Tuple

import fitz  # PyMuPDF

from .lexicon import COMMON_WORDS
from .model import OcrUnavailableError, Rect, UnreadableDocumentError, Word

RENDER_ZOOM = 2.0          # page images sent to the AI
OCR_DPI = 300
MIN_TEXT_CHARS = 25        # fewer letters than this in the text layer -> treat as a scan
IMAGE_PAGE_COVER = 0.5     # an image covering this much of the page -> treat as a scan
MAX_GARBAGE_RATIO = 0.35   # OCR words that do not look like words
MAX_UNREAD_INK = 0.30      # share of the page's ink that OCR did not turn into words
MIN_OCR_WORDS = 4
MIN_KNOWN_WORD_RATIO = 0.30  # share of OCR words that are everyday / court vocabulary
INK_SCALE = 100 / 72       # analysis render: 100 dpi
INK_LEVEL = 165            # grey level (0-255) below which a pixel counts as ink (pencil, faint pen)
_TESSDATA_DIRS = (
    "/usr/share/tesseract-ocr/5/tessdata", "/usr/share/tesseract-ocr/4.00/tessdata",
    "/usr/share/tesseract-ocr/tessdata", "/usr/share/tessdata", "/usr/local/share/tessdata",
    "/opt/homebrew/share/tessdata",
)


def find_tessdata() -> Optional[str]:
    """Folder holding eng.traineddata, or None. OCR runs inside PyMuPDF (its
    own Tesseract build); only the language data has to be installed."""
    cands = [os.environ.get("TESSDATA_PREFIX") or ""]
    cands += [os.path.join(cands[0], "tessdata")] if cands[0] else []
    cands += list(_TESSDATA_DIRS) + sorted(glob.glob("/usr/share/tesseract-ocr/*/tessdata"))
    for c in cands:
        if c and os.path.isfile(os.path.join(c, "eng.traineddata")):
            return c
    return None


def ocr_available() -> bool:
    return find_tessdata() is not None


def open_as_pdf(content: bytes, mime: str) -> "fitz.Document":
    """A working copy as a PDF: form fields baked into the page, rotation
    removed; an image upload becomes a one-page image-only PDF."""
    if mime == "application/pdf":
        try:
            doc = fitz.open(stream=content, filetype="pdf")
            if doc.needs_pass:
                raise UnreadableDocumentError("pdf_encrypted")
            try:
                doc.bake()  # widget / annotation text becomes page content we can find and remove
            except Exception:
                for page in doc:
                    if page.first_widget is not None or page.first_annot is not None:
                        raise UnreadableDocumentError("pdf_fields_not_flattened")
            for page in doc:
                if page.rotation:
                    page.remove_rotation()
            return doc
        except UnreadableDocumentError:
            raise
        except Exception as exc:
            raise UnreadableDocumentError("pdf_unreadable") from exc
    try:
        from PIL import Image, ImageOps

        img = Image.open(io.BytesIO(content))
        img = ImageOps.exif_transpose(img).convert("RGB")
        if max(img.size) > 3600:
            img.thumbnail((3600, 3600))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        w, h = img.size
    except Exception as exc:
        raise UnreadableDocumentError("image_unreadable") from exc
    doc = fitz.open()
    pw = 612.0
    page = doc.new_page(width=pw, height=max(pw * h / max(w, 1), 50.0))
    page.insert_image(page.rect, stream=buf.getvalue())
    return doc


def _alnum_chars(words: Sequence[Word]) -> int:
    return sum(sum(ch.isalnum() for ch in w.text) for w in words)


def text_words(page: "fitz.Page") -> List[Word]:
    return [Word(w[4], (w[0], w[1], w[2], w[3])) for w in page.get_text("words") if w[4].strip()]


def is_scan(page: "fitz.Page", words: Sequence[Word]) -> bool:
    area = abs(page.rect) or 1.0
    covered = 0.0
    for info in page.get_image_info():
        covered += abs(fitz.Rect(info["bbox"]) & page.rect)
    if covered / area >= IMAGE_PAGE_COVER:
        return True
    if _alnum_chars(words) < MIN_TEXT_CHARS:
        return bool(page.get_image_info()) or bool(page.get_drawings())
    return False


def ocr_words(page: "fitz.Page") -> List[Word]:
    td = find_tessdata()
    if not td:
        raise OcrUnavailableError("ocr_not_installed")
    try:
        tp = page.get_textpage_ocr(flags=0, language="eng", dpi=OCR_DPI, full=True, tessdata=td)
        raw = page.get_text("words", textpage=tp)
    except Exception as exc:
        raise OcrUnavailableError("ocr_failed") from exc
    return [Word(w[4], (w[0], w[1], w[2], w[3])) for w in raw if w[4].strip()]


_PLAUSIBLE = re.compile(r"[A-Za-z0-9]+(?:[-./:'()&@+,_][A-Za-z0-9]*)*")
_EDGE_PUNCT = ".,;:!?()[]{}\"'`-_/\\|*#$%&@<>=+~^"


def is_garbage(text: str) -> bool:
    """An OCR token that does not look like a word, a number or punctuation
    (stray symbols, or a long run of letters with no vowel)."""
    core = text.strip(_EDGE_PUNCT)
    if not core:
        return len(text) > 3
    if not _PLAUSIBLE.fullmatch(core):
        return True
    letters = sum(ch.isalpha() for ch in core)
    return letters >= 5 and core.isalpha() and not re.search(r"[aeiouyAEIOUY]", core)


def is_garbage_word(w: Word) -> bool:
    """Junk text, or a box far too wide for its letters: OCR "reading" a
    signature or a handwritten line as a short word."""
    if is_garbage(w.text):
        return True
    if w.rect:
        width, height = w.rect[2] - w.rect[0], max(w.rect[3] - w.rect[1], 1.0)
        chars = max(sum(ch.isalnum() for ch in w.text), 1)
        return width > chars * height * 1.6 + height
    return False


def garbage_ratio(words: Sequence[Word]) -> float:
    return sum(is_garbage_word(w) for w in words) / len(words) if words else 0.0


def known_word_ratio(words: Sequence[Word]) -> float:
    """PyMuPDF's OCR gives no per-word confidence, so this stands in for it:
    the share of words (3+ letters) that are everyday or court vocabulary.
    Printed court documents score 0.6-0.75; handwriting read as junk scores ~0."""
    toks = [t.upper() for t in (re.sub(r"[^A-Za-z]", "", w.text) for w in words) if len(t) >= 3]
    if not toks:
        return 0.0
    hit = sum(1 for t in toks if t in COMMON_WORDS or (t.endswith("S") and t[:-1] in COMMON_WORDS))
    return hit / len(toks)


def _gray(page: "fitz.Page", scale: float):
    from PIL import Image

    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), colorspace=fitz.csGRAY, alpha=False)
    return Image.frombytes("L", (pix.width, pix.height), pix.samples)


def unread_ink(page: "fitz.Page", read_rects: Sequence[Rect]) -> Tuple[List[Rect], float, bool]:
    """Ink on the page that is not inside any word we read: handwriting,
    signatures, stamps, text the OCR missed.

    Returns (regions to cover, share of all ink that was unread, page has ink). Ruled lines
    are ignored and small marks (a ticked checkbox) are left alone so the AI
    can still read the form's boxes."""
    from PIL import Image, ImageDraw

    scale = INK_SCALE
    img = _gray(page, scale).point(lambda v: 1 if v < INK_LEVEL else 0)
    w, h = img.size
    if not w or not h:
        return [], 0.0, False
    long_run = re.compile(rb"\x01{42,}")

    def drop_lines(im):
        data = im.tobytes()
        ww = im.size[0]
        rows = [long_run.sub(lambda m: b"\x00" * len(m.group(0)), data[i:i + ww]) for i in range(0, len(data), ww)]
        return Image.frombytes("L", im.size, b"".join(rows))

    img = drop_lines(img)
    img = drop_lines(img.transpose(Image.Transpose.TRANSPOSE)).transpose(Image.Transpose.TRANSPOSE)
    total = sum(img.tobytes())
    if total < 40:
        return [], 0.0, False
    draw = ImageDraw.Draw(img)
    for r in read_rects:
        draw.rectangle([r[0] * scale - 2, r[1] * scale - 2, r[2] * scale + 2, r[3] * scale + 2], fill=0)
    cell = 6
    gw, gh = max(w // cell, 1), max(h // cell, 1)
    small = img.point(lambda v: 255 if v else 0).resize((gw, gh), Image.Resampling.BOX)
    cells = small.tobytes()
    inky = bytearray(1 if v >= 20 else 0 for v in cells)  # >= ~3 dark pixels of 36
    seen = bytearray(len(inky))
    regions: List[Rect] = []
    unread = 0
    for start in range(len(inky)):
        if not inky[start] or seen[start]:
            continue
        stack, comp = [start], []
        seen[start] = 1
        while stack:
            c = stack.pop()
            comp.append(c)
            cx, cy = c % gw, c // gw
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < gw and 0 <= ny < gh:
                        n = ny * gw + nx
                        if inky[n] and not seen[n]:
                            seen[n] = 1
                            stack.append(n)
        xs = [c % gw for c in comp]
        ys = [c // gw for c in comp]
        x0, x1, y0, y1 = min(xs), max(xs) + 1, min(ys), max(ys) + 1
        bw, bh = (x1 - x0) * cell / scale, (y1 - y0) * cell / scale
        if (bw >= 22 or bh >= 22) and len(comp) >= 3:
            regions.append((x0 * cell / scale - 1, y0 * cell / scale - 1, x1 * cell / scale + 1, y1 * cell / scale + 1))
            unread += sum(cells[c] for c in comp) * cell * cell // 255
    return regions, min(unread / total, 1.0), True


def check_ocr_quality(words: Sequence[Word], unread_share: float, has_ink: bool) -> None:
    """Fail closed when a scanned page was not read well enough to redact."""
    if not has_ink:
        return
    if len(words) < MIN_OCR_WORDS:
        raise UnreadableDocumentError("ocr_no_text")
    if garbage_ratio(words) > MAX_GARBAGE_RATIO:
        raise UnreadableDocumentError("ocr_low_quality")
    if known_word_ratio(words) < MIN_KNOWN_WORD_RATIO:
        raise UnreadableDocumentError("ocr_low_confidence")
    if unread_share > MAX_UNREAD_INK:
        raise UnreadableDocumentError("ocr_low_coverage")


def black_out(page: "fitz.Page", rects: Sequence[Rect]) -> None:
    """Remove what is under each rectangle (text, image pixels) and paint it black."""
    if not rects:
        return
    prect = page.rect
    for r in rects:
        h = r[3] - r[1]
        inner = fitz.Rect(r[0] - 0.5, r[1] + 0.18 * h, r[2] + 0.5, r[3] - 0.18 * h) & prect
        if not inner.is_empty:
            page.add_redact_annot(inner, fill=(0, 0, 0), cross_out=False)
    page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_PIXELS)
    shape = page.new_shape()
    for r in rects:
        shape.draw_rect(fitz.Rect(r[0] - 1, r[1] - 0.5, r[2] + 1, r[3] + 0.5) & prect)
    shape.finish(color=(0, 0, 0), fill=(0, 0, 0), width=0)
    shape.commit(overlay=True)


def boxes_are_black(page: "fitz.Page", rects: Sequence[Rect]) -> bool:
    """Sample the rendered page: every redaction rectangle must be solid black."""
    if not rects:
        return True
    pix = page.get_pixmap(colorspace=fitz.csGRAY, alpha=False)
    for r in rects:
        x0, x1 = (max(0, min(pix.width - 1, int(v))) for v in (r[0] + 0.5, r[2] - 0.5))
        y0, y1 = (max(0, min(pix.height - 1, int(v))) for v in (r[1] + 0.5, r[3] - 0.5))
        for fx in (0.15, 0.5, 0.85):
            for fy in (0.3, 0.5, 0.7):
                x = int(x0 + (x1 - x0) * fx)
                y = int(y0 + (y1 - y0) * fy)
                if pix.pixel(x, y)[0] > 40:
                    return False
    return True


def stamp_labels(page: "fitz.Page", boxes: Sequence[Tuple[Rect, str]]) -> None:
    """Write the label in white on its black box, when it fits."""
    for r, label in boxes:
        if not label:
            continue
        rect = fitz.Rect(r)
        size = min(rect.height * 0.72, 9.0)
        text = f"[{label}]"
        while size >= 3.5 and fitz.get_text_length(text, fontname="helv", fontsize=size) > rect.width - 1:
            size -= 0.5
        if size < 3.5:
            continue
        page.insert_text((rect.x0 + 0.5, rect.y1 - (rect.height - size * 0.8) / 2 - size * 0.1), text,
                         fontname="helv", fontsize=size, color=(1, 1, 1), overlay=True)


def render_png(page: "fitz.Page") -> bytes:
    return page.get_pixmap(matrix=fitz.Matrix(RENDER_ZOOM, RENDER_ZOOM), alpha=False).tobytes("png")
