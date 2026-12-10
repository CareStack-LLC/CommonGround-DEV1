"""Synthetic court documents for the redaction tests. Built in code with
PyMuPDF from an invented family: no real court document is used anywhere."""
from __future__ import annotations

from datetime import date

import fitz

from app.services.doc_redaction import KnownEntities, KnownPerson

CASE_NUMBER = "24FL01234"
SSN = "123-45-6789"
ATTORNEY = "Marcus T. Bell"
BAR_NUMBER = "234567"
FIRM = "Bell & Associates LLP"
FIRM_ADDRESS = "500 Capitol Mall, Suite 1200"
JUDGE = "Patricia Alvarez"
THERAPIST = "Alan Whitmore"
SUPERVISOR = "Karen Okafor"
EXCHANGE_ADDRESS = "100 Main Street, Springfield, CA 94016"

MOTHER = KnownPerson(role="parent_a", first="Jane", middle="Q", last="Doe", dob=date(1985, 7, 14),
                     phones=["(415) 555-0134"], emails=["jane.doe@example.com"],
                     addresses=["742 Evergreen Terrace, Springfield, CA 94016"])
FATHER = KnownPerson(role="parent_b", first="John", middle="R", last="Doe", dob=date(1983, 11, 2),
                     phones=["510-555-0199"], emails=["jrdoe83@example.net"],
                     addresses=["1600 Pennsylvania Avenue Apt 4B, Oakland, CA 94607"])
EMMA = KnownPerson(role="child", first="Emma", middle="Rose", last="Doe", dob=date(2018, 3, 3))
LIAM = KnownPerson(role="child", first="Liam", middle="James", last="Doe", dob=date(2020, 12, 25))


def family() -> KnownEntities:
    return KnownEntities(parents=[MOTHER, FATHER], children=[EMMA, LIAM])


# Every written form of a seeded value that must never reach the AI.
SEEDED = [
    "Jane", "John", "Doe", "Emma", "Liam", "DOE, JANE", "J. Doe",
    "03/03/2018", "3/3/18", "March 3, 2018", "2018-03-03", "12/25/2020", "December 25, 2020",
    "07/14/1985", "July 14, 1985", "11/02/1983",
    "555-0134", "555-0199", "555-0177", "jane.doe@example.com", "jrdoe83@example.net",
    "Evergreen", "Pennsylvania", "94016", "94607", "Capitol Mall", "95814", "100 Main",
    CASE_NUMBER, SSN, "Bell", "Marcus", BAR_NUMBER, "bellfamilylaw", "Alvarez", "Patricia",
    "Whitmore", "Okafor", "Karen",
]


def leaks_in(text: str) -> list:
    """Seeded values present in ``text`` as whole words (case-insensitive, whitespace-tolerant)."""
    import re

    flat = " ".join(text.split())
    out = []
    for v in SEEDED:
        rx = r"(?<![A-Za-z0-9])" + r"\s*".join(re.escape(part) for part in v.split()) + r"(?![A-Za-z0-9])"
        if re.search(rx, flat, re.I):
            out.append(v)
    return out


def _write(page, rows, size=10):
    """rows: (x, y, text). Returns {text: Rect} for the rows written."""
    for x, y, text in rows:
        page.insert_text((x, y), text, fontsize=size, fontname="helv")


def _checkbox(page, x, y, checked):
    r = fitz.Rect(x, y - 8, x + 8, y)
    page.draw_rect(r, color=(0, 0, 0), width=0.8)
    if checked:
        page.draw_line(r.tl, r.br, color=(0, 0, 0), width=1.2)
        page.draw_line(r.tr, r.bl, color=(0, 0, 0), width=1.2)


def _caption(page, form: str, title: str):
    """A Judicial Council style caption box (top of FL-300 / FL-311)."""
    page.draw_rect(fitz.Rect(36, 36, 576, 250), color=(0, 0, 0), width=0.8)
    page.draw_line((400, 36), (400, 250), color=(0, 0, 0), width=0.8)
    page.draw_line((36, 150), (576, 150), color=(0, 0, 0), width=0.8)
    _write(page, [
        (40, 48, "ATTORNEY OR PARTY WITHOUT ATTORNEY"), (250, 48, f"STATE BAR NUMBER: {BAR_NUMBER}"),
        (40, 62, f"NAME: {ATTORNEY}"),
        (40, 76, f"FIRM NAME: {FIRM}"),
        (40, 90, f"STREET ADDRESS: {FIRM_ADDRESS}"),
        (40, 104, "CITY: Sacramento"), (190, 104, "STATE: CA"), (270, 104, "ZIP CODE: 95814"),
        (40, 118, "TELEPHONE NO.: (916) 555-0177"), (250, 118, "FAX NO.:"),
        (40, 132, "EMAIL ADDRESS: mbell@bellfamilylaw.example"),
        (40, 146, "ATTORNEY FOR (name): Jane Q. Doe"),
        (405, 48, "FOR COURT USE ONLY"),
        (40, 164, "SUPERIOR COURT OF CALIFORNIA, COUNTY OF SACRAMENTO"),
        (40, 178, "STREET ADDRESS: 3341 Power Inn Road"),
        (40, 192, "BRANCH NAME: William R. Ridgeway Family Relations Courthouse"),
        (40, 210, "PETITIONER: JANE Q. DOE"),
        (40, 224, "RESPONDENT: JOHN R. DOE"),
        (40, 238, "OTHER PARENT/PARTY:"),
        (405, 164, "CASE NUMBER:"), (405, 180, CASE_NUMBER),
    ], size=9)
    _write(page, [(40, 270, title)], size=12)
    _write(page, [(480, 770, f"{form}, Page 1")], size=8)


def fl311_pdf() -> bytes:
    """A digital FL-311-like form: caption, minor-children table, checkboxes, schedule."""
    doc = fitz.open()
    p = doc.new_page()
    _caption(p, "FL-311", "CHILD CUSTODY AND VISITATION (PARENTING TIME) APPLICATION ATTACHMENT")
    _write(p, [
        (40, 295, "1. Minor children"),
        (50, 310, "Child's name"), (260, 310, "Birthdate"), (380, 310, "Age"),
        (50, 324, "Emma Rose Doe"), (260, 324, "03/03/2018"), (380, 324, "6"),
        (50, 338, "Liam James Doe"), (260, 338, "12/25/2020"), (380, 338, "4"),
        (40, 362, "2. Custody. Custody of the minor children is requested as follows:"),
        (50, 378, "a. Physical custody of children to"), (230, 378, "Petitioner"), (310, 378, "Respondent"),
        (390, 378, "Both jointly"),
        (50, 394, "b. Legal custody of children to"), (230, 394, "Petitioner"), (310, 394, "Respondent"),
        (390, 394, "Both jointly"),
        (40, 418, "4. Visitation (parenting time). Respondent will have the children:"),
        (50, 434, "The 1st, 3rd and 5th weekends of the month from Friday at 6:00 PM to Sunday at 6:00 PM."),
        (50, 448, "Every Wednesday from 3:00 PM to 8:00 PM, starting January 10, 2025."),
        (40, 472, "7. Transportation for visitation and place of exchange."),
        (50, 488, f"The exchange point at the beginning of the visit will be at: {EXCHANGE_ADDRESS}"),
        (40, 512, "8. Travel with children. The parties must have written permission to take the children out of"),
        (50, 526, "the State of California."),
        (40, 550, "13. Other. Emma will continue weekly therapy with her therapist, Dr. Alan Whitmore."),
        (50, 564, "Visits will be supervised by Karen Okafor until further order. Child support of $650 per month."),
        (40, 640, "Date: January 5, 2025"),
        (40, 676, "Jane Q. Doe"),
        (40, 690, "(TYPE OR PRINT NAME)"), (300, 690, "(SIGNATURE OF DECLARANT)"),
    ])
    for x, y, on in [(218, 378, True), (298, 378, False), (378, 378, False),
                     (218, 394, False), (298, 394, False), (378, 394, True)]:
        _checkbox(p, x, y, on)
    data = doc.tobytes()
    doc.close()
    return data


def fl300_pdf() -> bytes:
    """A digital FL-300-like first page: caption box and the request."""
    doc = fitz.open()
    p = doc.new_page()
    _caption(p, "FL-300", "REQUEST FOR ORDER")
    _write(p, [
        (40, 295, "1. TO (name(s)): John R. Doe"),
        (40, 311, "2. A COURT HEARING WILL BE HELD AS FOLLOWS:"),
        (50, 327, "a. Date: February 14, 2025"), (220, 327, "Time: 8:30 AM"), (340, 327, "Dept.: 121"),
        (40, 351, "The orders requested concern the following children:"),
        (50, 367, "Child's name"), (260, 367, "Date of birth"), (380, 367, "Age"),
        (50, 381, "Emma Rose Doe"), (260, 381, "March 3, 2018"), (380, 381, "6"),
        (50, 395, "Liam James Doe"), (260, 395, "December 25, 2020"), (380, 395, "4"),
        (40, 419, "3. Petitioner's contact details: 742 Evergreen Terrace, Springfield, CA 94016;"),
        (50, 433, "telephone (415) 555-0134; email jane.doe@example.com; date of birth 07/14/1985;"),
        (50, 447, f"SSN {SSN}."),
        (40, 471, "4. Respondent's contact details: 1600 Pennsylvania Avenue Apt 4B, Oakland, CA 94607;"),
        (50, 485, "telephone 510-555-0199; email jrdoe83@example.net; DOB 11/02/1983."),
        (40, 509, "5. Petitioner requests joint legal custody and primary physical custody to Petitioner."),
        (40, 600, "Date: January 5, 2025"), (300, 600, "Hon. Patricia Alvarez"),
        (300, 614, "JUDICIAL OFFICER"),
    ])
    _checkbox(p, 28, 509, True)
    data = doc.tobytes()
    doc.close()
    return data


ORDER_TEXT = [
    "SUPERIOR COURT OF CALIFORNIA, COUNTY OF SACRAMENTO",
    "",
    "In re the Marriage of Jane Q. Doe and John R. Doe",
    f"Case No. {CASE_NUMBER}",
    "",
    "STIPULATED CUSTODY ORDER",
    "",
    "This matter came before the Honorable Patricia Alvarez on January 5, 2025. Petitioner, Jane Q. Doe,",
    "appeared with her attorney Marcus T. Bell, Esq. (SBN 234567). Respondent John R. Doe appeared",
    "in pro per. The parties have two minor children: Emma Rose Doe, born March 3, 2018, and",
    "Liam James Doe, born December 25, 2020.",
    "",
    "1. Legal custody. The parties shall share joint legal custody of the children.",
    "2. Physical custody. Jane shall have primary physical custody. John shall have the children on the",
    "first, third and fifth weekends of each month from Friday at 6:00 PM until Sunday at 6:00 PM,",
    "and every Wednesday from 3:00 PM to 8:00 PM.",
    f"3. Exchanges shall take place at {EXCHANGE_ADDRESS}.",
    "4. Thanksgiving shall alternate: Respondent in odd years, Petitioner in even years.",
    "5. Emma shall continue weekly therapy with Dr. Alan Whitmore. Mr. Doe's visits with Liam shall be",
    "supervised by Karen Okafor until further order of the court.",
    "6. Child support. Respondent shall pay $650 per month beginning February 1, 2025.",
    "7. Neither parent shall remove the children from the State of California without written consent.",
    "Mother may be reached at (415) 555-0134 or jane.doe@example.com; Father at 510-555-0199.",
    "",
    "Dated: January 5, 2025                                   Hon. Patricia Alvarez",
    "                                                         JUDGE OF THE SUPERIOR COURT",
]


def order_pdf() -> bytes:
    """A free-form typed court order (no form fields)."""
    doc = fitz.open()
    p = doc.new_page()
    y = 72
    for line in ORDER_TEXT:
        if line.strip():
            p.insert_text((60, y), line, fontsize=10, fontname="helv")
        y += 16
    data = doc.tobytes()
    doc.close()
    return data


def page_png(pdf_bytes: bytes, page: int = 0, zoom: float = 3.0) -> bytes:
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    png = doc[page].get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False).tobytes("png")
    doc.close()
    return png


def scanned(pdf_bytes: bytes) -> bytes:
    """The same pages as an image-only PDF (what a scanner produces): no text layer."""
    src = fitz.open(stream=pdf_bytes, filetype="pdf")
    out = fitz.open()
    for page in src:
        pix = page.get_pixmap(matrix=fitz.Matrix(3, 3), alpha=False)
        np_ = out.new_page(width=page.rect.width, height=page.rect.height)
        np_.insert_image(np_.rect, pixmap=pix)
    data = out.tobytes()
    out.close()
    src.close()
    return data


def scribble_pdf() -> bytes:
    """An image-only page of handwriting-like strokes that OCR cannot read."""
    doc = fitz.open()
    p = doc.new_page()
    import math

    for row in range(14):
        y = 90 + row * 44
        pts = [fitz.Point(60 + i * 6, y + 12 * math.sin(i * 0.9 + row) + 7 * math.sin(i * 2.3)) for i in range(80)]
        p.draw_polyline(pts, color=(0, 0, 0), width=1.4)
    return scanned(doc.tobytes())


def ocr_text(png_or_pdf: bytes, filetype: str = "png") -> str:
    """Re-read an artefact with local OCR (tests only)."""
    from app.services.doc_redaction import find_tessdata

    doc = fitz.open(stream=png_or_pdf, filetype=filetype)
    if filetype != "pdf":
        doc = fitz.open("pdf", doc.convert_to_pdf())
    out = []
    for page in doc:
        tp = page.get_textpage_ocr(flags=0, language="eng", dpi=300, full=True, tessdata=find_tessdata())
        out.append(page.get_text("text", textpage=tp))
    doc.close()
    return "\n".join(out)
