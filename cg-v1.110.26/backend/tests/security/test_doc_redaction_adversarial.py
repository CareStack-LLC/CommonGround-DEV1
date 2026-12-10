"""Adversarial leak probe for court-document redaction.

One typed court order written to be awkward: hyphenated and apostrophised
surnames (with a typographic apostrophe), a diacritic, nicknames, "LAST,
FIRST" in capitals, spelled-out address words and state, a ZIP after a state
name, initials, honorifics, and numbers in several groupings. It is run as a
digital PDF and as a scan, with and without the family's known values (the
court-portal FL-300 / FL-311 path has none).

Checked: the outbound text, and what OCR can read back off the redacted page
images. Everything is invented. The digital text checks always run; checks
that need local OCR skip with a reason when the language data is missing."""
import re
from datetime import date

import fitz
import pytest

from app.services.doc_redaction.model import norm_text
from app.services.doc_redaction.pipeline import DOCX
from app.services.doc_redaction import (
    KnownEntities,
    KnownPerson,
    OutboundLeakError,
    find_tessdata,
    ocr_available,
    redact_documents,
)

needs_ocr = pytest.mark.skipif(
    not ocr_available(),
    reason="local OCR unavailable: Tesseract language data (eng.traineddata) not found; "
           "install tesseract-ocr-eng or set TESSDATA_PREFIX",
)
PDF = "application/pdf"


def family() -> KnownEntities:
    return KnownEntities(
        parents=[
            KnownPerson(role="parent_a", first="Marisol", middle="Inez", last="Delacroix-Nwosu",
                        dob=date(1987, 2, 9), phones=["(213) 555-0147"], emails=["marisol.dn@example.org"],
                        addresses=["4821 W. Adams Blvd, Apt 3B, Los Angeles, CA 90016"]),
            KnownPerson(role="parent_b", first="Thaddeus", last="O'Rourke", dob=date(1985, 11, 30),
                        phones=["323.555.0199"], emails=["t.orourke@example.net"],
                        addresses=["77 Sycamore Ct., Pasadena, CA 91101"]),
        ],
        children=[
            KnownPerson(role="child", first="Zoë", last="Delacroix-O'Rourke", dob=date(2017, 3, 4),
                        other_names=["Zozo"]),
            KnownPerson(role="child", first="Bartholomew", last="O'Rourke", dob=date(2019, 12, 25),
                        other_names=["Bart"]),
        ],
        case_numbers=["23STFL04417"],
    )


SEEDS = [
    "Marisol", "Delacroix", "Nwosu", "Thaddeus", "O'Rourke", "ORourke", "O’Rourke", "Rourke", "Zoë", "Zoe",
    "Zozo", "Bartholomew", "Bart ", "213) 555-0147", "2135550147", "213-555-0147", "323.555.0199",
    "323-555-0199", "marisol.dn@example.org", "t.orourke@example.net", "4821", "Adams Blvd", "Adams", "Sycamore",
    "90016", "91101", "23STFL04417", "23-STFL-04417", "02/09/1987", "2/9/87", "February 9, 1987", "11/30/1985",
    "03/04/2017", "3/4/17", "March 4, 2017", "Mar. 4, 2017", "12/25/2019", "December 25, 2019", "2017-03-04",
    "601-44-9321", "601 44 9321", "Okonkwo-Reyes", "Okonkwo", "Pemberton", "Vasquez", "Halloran", "SBN 284511",
    "284511", "D4471923", "4417-8820-1193-5506", "5506", "Featherstonehaugh", "1200 Wilshire", "90017",
    "626-555-0110", "Inez", "Priya", "Cornelius", "Lucinda",
]
# A nickname that never appears next to a detected name cannot be learned
# without known values. This is the only accepted residual, and only then.
UNLINKED_NICKNAMES = {"Zozo"}

ORDER = """SUPERIOR COURT OF CALIFORNIA, COUNTY OF LOS ANGELES
ATTORNEY OR PARTY WITHOUT ATTORNEY: Priya Okonkwo-Reyes (SBN 284511)
Pemberton & Vasquez LLP, 1200 Wilshire Blvd Suite 900, Los Angeles, CA 90017
TELEPHONE NO.: 626-555-0110
PETITIONER: DELACROIX-NWOSU, MARISOL INEZ
RESPONDENT: Thaddeus O’Rourke
CASE NUMBER: 23-STFL-04417
FINDINGS AND ORDER AFTER HEARING
The Honorable Judge Cornelius Halloran presiding.
1. The minor children are Zoë Delacroix-O'Rourke (born March 4, 2017) and
Bartholomew "Bart" O'Rourke, DOB 12/25/2019.
2. Mother (Marisol Delacroix-Nwosu, DOB 2/9/87, SSN 601-44-9321, CDL D4471923) resides at
4821 West Adams Boulevard, Apartment 3B, Los Angeles, California 90016. Phone 213-555-0147.
3. Father, T. O'Rourke (born 11/30/1985), resides at 77 Sycamore Court, Pasadena CA 91101; tel 323-555-0199;
email T.ORourke@Example.net. Mother's email: marisol.dn@example.org.
4. Zozo and Bart shall be with Father every other weekend from Friday 6:00 p.m. to Sunday 6:00 p.m.,
starting January 8, 2027. Exchanges at 77 Sycamore Ct, Pasadena.
5. MARISOL shall not discuss the case with Zoe. Ms. Delacroix-Nwosu and Mr. O'Rourke share legal custody.
6. Child support of $850 per month to account 4417-8820-1193-5506.
7. Zoë attends weekly therapy with Dr. Lucinda Featherstonehaugh on Wednesdays at 4:00 p.m.
8. Thanksgiving: even years with Mother, odd years with Father. Winter break split at noon December 26.
"""
SCHEDULE_FACTS = ["every other weekend", "Friday 6:00", "Sunday 6:00", "January 8, 2027", "$850", "Thanksgiving",
                  "even years", "December 26", "Wednesdays", "4:00"]


def order_pdf(scanned: bool = False) -> bytes:
    doc = fitz.open()
    page = doc.new_page(width=612, height=792)
    y = 50
    for line in ORDER.split("\n"):
        page.insert_text((40, y), line, fontsize=9.5, fontname="helv")
        y += 14
    data = doc.tobytes()
    if not scanned:
        return data
    pix = fitz.open(stream=data, filetype="pdf")[0].get_pixmap(matrix=fitz.Matrix(2.5, 2.5))
    out = fitz.open()
    p = out.new_page(width=612, height=792)
    p.insert_image(p.rect, stream=pix.tobytes("png"))
    return out.tobytes()


def docx(*lines: str) -> bytes:
    """A Word file: keeps every Unicode character exactly (PDF base fonts do not)."""
    import io

    from docx import Document

    d = Document()
    for line in lines:
        d.add_paragraph(line)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def seeds_in(text: str) -> set:
    low = text.lower()
    return {s for s in SEEDS if s.lower() in low}


def read_back(png: bytes) -> str:
    """What could be read off a redacted page image (local OCR)."""
    doc = fitz.open()
    page = doc.new_page(width=612, height=792)
    page.insert_image(page.rect, stream=png)
    tp = page.get_textpage_ocr(flags=0, full=True, dpi=200, language="eng", tessdata=find_tessdata())
    return page.get_text(textpage=tp)


def run(scanned: bool, known):
    result = redact_documents([(order_pdf(scanned), PDF)], known)
    doc = result.documents[0]
    assert doc.page_kinds == ["ocr" if scanned else "text"]
    return result, doc.text(), doc.images


# ------------------------------------------------------------- outbound text

def test_digital_with_known_values_leaks_nothing_in_text():
    _result, text, _images = run(False, family())
    assert seeds_in(text) == set()
    assert [f for f in SCHEDULE_FACTS if f.lower() in text.lower()] == SCHEDULE_FACTS
    assert "COUNTY OF LOS ANGELES" in text  # court and county stay
    assert "RESPONDENT: [RESPONDENT]\n" in text  # no remnant after the typographic apostrophe


def test_digital_without_known_values_leaks_only_unlinked_nicknames():
    """Court-portal path: nothing is known about the family."""
    result, text, _images = run(False, None)
    assert seeds_in(text) <= UNLINKED_NICKNAMES
    assert [f for f in SCHEDULE_FACTS if f.lower() in text.lower()] == SCHEDULE_FACTS
    labels = result.labels.entries
    # rehydrates as written in the PDF (the base-14 font stores the apostrophe as another glyph)
    assert norm_text(labels["RESPONDENT"].value) == "Thaddeus O'Rourke"
    assert labels["CHILD_2"].value == 'Bartholomew "Bart" O\'Rourke'
    assert "[CHILD_2] shall be with Father" in text or "and [CHILD_2] shall" in text  # the nickname was learned


@needs_ocr
def test_scanned_with_known_values_leaks_nothing_in_text():
    result, text, _images = run(True, family())
    assert seeds_in(text) == set()
    assert [f for f in SCHEDULE_FACTS if f.lower() in text.lower()] == SCHEDULE_FACTS
    assert result.stats["ACCOUNT"] == 1  # OCR splits the account number; it is still one ACCOUNT span


@needs_ocr
def test_scanned_without_known_values_leaks_only_unlinked_nicknames():
    _result, text, _images = run(True, None)
    assert seeds_in(text) <= UNLINKED_NICKNAMES
    assert [f for f in SCHEDULE_FACTS if f.lower() in text.lower()] == SCHEDULE_FACTS


# ------------------------------------------------ redacted images, read back

@needs_ocr
@pytest.mark.parametrize("scanned", [False, True])
def test_images_with_known_values_show_nothing(scanned):
    _result, _text, images = run(scanned, family())
    assert images
    for png in images:
        assert seeds_in(read_back(png)) == set()


@needs_ocr
@pytest.mark.parametrize("scanned", [False, True])
def test_images_without_known_values_show_only_unlinked_nicknames(scanned):
    _result, _text, images = run(scanned, None)
    for png in images:
        back = read_back(png)
        assert seeds_in(back) <= UNLINKED_NICKNAMES
        assert "Thanksgiving" in back and "weekend" in back  # the order itself is still legible


# ------------------------------------------------------------ outbound guard

@pytest.mark.parametrize("planted", [
    "Rourke", "the ORourke household", "NWOSU", "Delacroix", "zoe", "Inez", "Bart was late",
    "ZIP 90016", "lives at 4821", "on Sycamore", "2135550147", "213 555 0147", "(323) 555 0199",
    "23 STFL 04417", "601449321", "601 44 9321", "4417882011935506", "d4471923", "284 511",
])
def test_guard_refuses_remnants_and_regrouped_numbers(planted):
    """The last check must catch a name fragment or a regrouped number on its own."""
    result, _text, _images = run(False, family())
    with pytest.raises(OutboundLeakError) as err:
        result.guard([f"Note for the reader: {planted}."])
    assert planted.lower() not in str(err.value).lower() + repr(err.value.counts).lower()


@pytest.mark.parametrize("planted", ["Rourke", "Okonkwo", "Bart", "Featherstonehaugh", "T. O'Rourke", "HALLORAN"])
def test_guard_refuses_learned_name_words_without_known_values(planted):
    result, _text, _images = run(False, None)
    with pytest.raises(OutboundLeakError):
        result.guard([f"Note for the reader: {planted} was present."])


def test_guard_accepts_the_redacted_text_and_plain_instructions():
    result, text, _images = run(False, family())
    result.guard([text, "Extract the schedule. Friday 6:00 p.m., $850, December 26, Los Angeles, California."])


# -------------------------------------------------------------- general rules

@pytest.mark.parametrize("line, gone", [
    ("She lives in Portland, Oregon 97201 now.", "97201"),
    ("Mail to Austin TX 78701-4321.", "78701"),
    ("Residence: Albany, New York, 12207", "12207"),
    ("Tulsa, OKLAHOMA 74103", "74103"),
])
def test_zip_after_any_state_is_removed_and_the_place_stays(line, gone):
    doc = fitz.open()
    doc.new_page().insert_text((40, 60), "Findings and order after hearing. " + line, fontsize=10)
    text = redact_documents([(doc.tobytes(), PDF)], None).documents[0].text()
    assert gone not in text
    assert re.search(r"Portland|Austin|Albany|Tulsa", text)


@pytest.mark.parametrize("written", [
    "4821 West Adams Boulevard, Apartment 3B, Los Angeles, California 90016",
    "4821 W Adams Blvd #3B, Los Angeles CA 90016",
    "4821 W. ADAMS BLVD., UNIT 3B",
    "4821 West Adams Blvd",
    "77 Sycamore Court, Pasadena, California 91101-2200",
    "77 Sycamore Ct",
])
def test_known_address_matches_spelled_out_and_abbreviated_forms(written):
    doc = fitz.open()
    doc.new_page().insert_text((40, 60), f"The exchange is at {written} on Fridays.", fontsize=10)
    text = redact_documents([(doc.tobytes(), PDF)], family()).documents[0].text()
    assert seeds_in(text) == set() and "3B" not in text
    assert text.startswith("The exchange is at [ADDRESS_") and text.endswith("on Fridays.")


@pytest.mark.parametrize("written", [
    "Thaddeus O’Rourke", "THADDEUS O'ROURKE", "Thaddeus OʼRourke", "Thaddeus ORourke", "O’Rourke, Thaddeus",
    "T. O`Rourke", "Mr. O‘Rourke", "Zoe Delacroix–O’Rourke", "ZOË", "Marisol Delacroix—Nwosu",
    "Ms. Nwosu", "the Delacroix-Nwosu home", "Bartholomew's", "Thaddeus O’Rourke’s",
])
def test_apostrophes_dashes_diacritics_and_case_in_names(written):
    body = docx(f"Custody was discussed with {written} on Friday.")
    text = redact_documents([(body, DOCX)], family()).documents[0].text()
    assert seeds_in(text) == set(), text
    assert text.startswith("Custody was discussed with") and "on Friday." in text


def test_caption_names_are_propagated_everywhere_without_known_values():
    lines = [
        "PETITIONER: Wilhelmina Castellanos-Achebe",
        "RESPONDENT: Ignatius D’Amboise",
        "The minor children are Persephone D'Amboise (born 5/6/2016) and Leopold \"Leo\" D'Amboise, age 4.",
        "Mother (Wilhelmina Castellanos-Achebe, DOB 1/2/1988) and Father, I. D'Amboise, agree.",
        "WILHELMINA and Mr. D'AMBOISE share custody. Ms. Achebe drives Leo and Persephone's friend.",
        "Dr. D’Amboise's office called. Ignatius's turn is every Tuesday at 5:00 p.m.",
    ]
    text = redact_documents([(docx(*lines), DOCX)], None).documents[0].text()
    for name in ("Wilhelmina", "Castellanos", "Achebe", "Ignatius", "Amboise", "Persephone", "Leopold", "Leo ",
                 "5/6/2016", "1/2/1988"):
        assert name.lower() not in text.lower(), (name, text)
    assert "every Tuesday at 5:00 p.m." in text and "[DOB_CHILD_1]" in text
