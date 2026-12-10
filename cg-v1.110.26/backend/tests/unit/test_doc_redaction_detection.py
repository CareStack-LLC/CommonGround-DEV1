"""Detection, labelling and rehydration rules of app.services.doc_redaction.

Pure and fast: text goes through the same pipeline a Word upload uses (no
geometry, no OCR). Every name and number here is invented."""
import io
import logging
import re
from datetime import date

import pytest

from tests.unit import doc_redaction_fixtures as fx

from app.schemas.custody_order import CustodyOrderExtraction
from app.services.doc_redaction import (
    DocRedactionError,
    KnownEntities,
    KnownPerson,
    OutboundLeakError,
    redact_documents,
)
from app.services.doc_redaction import context as context_layer
from app.services.doc_redaction.known import KnownMatchers
from app.services.doc_redaction.labels import LABEL_RE
from app.services.doc_redaction.model import Hit, Word, build_page, plain_page
from app.services.doc_redaction.patterns import scan_patterns
from app.services.doc_redaction.pipeline import DOCX


def docx(*lines: str) -> bytes:
    from docx import Document

    d = Document()
    for line in lines:
        d.add_paragraph(line)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def redact(*lines: str, known=None):
    result = redact_documents([(docx(*lines), DOCX)], known)
    return result.documents[0].text(), result


def gone(text: str, *values: str) -> None:
    flat = " ".join(text.split()).lower()
    for v in values:
        assert v.lower() not in flat, f"{v!r} still present in: {text!r}"


# ---------------------------------------------------------------- known values

@pytest.mark.parametrize("written", [
    "Jane Doe", "JANE DOE", "jane doe", "Jane Q. Doe", "Jane Q Doe", "JANE Q. DOE", "Jane Quinn Doe",
    "Doe, Jane", "DOE, JANE", "DOE, JANE Q.", "Doe Jane", "J. Doe", "J Doe", "Jane  Doe", "Jane\tDoe",
    "Jane", "Ms. Doe", "the Doe children", "Jane's", "JANE",
])
def test_known_parent_name_in_every_written_form(written):
    text, _ = redact(f"Custody is awarded to {written} beginning in June.", known=fx.family())
    gone(text, "jane", "doe")
    assert "beginning in June" in text and "Custody is awarded to" in text


def test_name_split_across_lines_and_punctuation_variants():
    known = KnownEntities(parents=[KnownPerson(role="parent_a", first="Mary-Anne", last="O'Brien")])
    text, _ = redact("Mary Anne OBrien and MARY-ANNE O’BRIEN agree.", "The mother is Mary-Anne",
                     "O'Brien of this county.", known=known)
    gone(text, "brien", "mary")


@pytest.mark.parametrize("written", [
    "03/03/2018", "3/3/2018", "3/3/18", "03/03/18", "03-03-2018", "03.03.2018", "2018-03-03", "2018/03/03",
    "March 3, 2018", "March 3 2018", "Mar 3, 2018", "Mar. 3, 2018", "March 3rd, 2018", "3 March 2018",
    "3rd day of March, 2018", "MARCH 3, 2018", "03032018",
])
def test_known_child_birth_date_in_every_written_form(written):
    text, result = redact(f"The child was on {written} delivered; exchanges start March 4, 2018 at 6:00 PM.",
                          known=fx.family())
    assert written.lower() not in text.lower()
    assert "[DOB_CHILD_1]" in text
    assert "March 4, 2018" in text and "6:00 PM" in text  # other dates and times stay
    assert result.labels.get("[DOB_CHILD_1]").iso == "2018-03-03"


@pytest.mark.parametrize("written", [
    "(415) 555-0134", "415-555-0134", "415.555.0134", "415 555 0134", "4155550134", "+1 415-555-0134",
    "1-415-555-0134", "jane.doe@example.com", "JANE.DOE@EXAMPLE.COM",
    "742 Evergreen Terrace, Springfield, CA 94016", "742 Evergreen Ter", "742 EVERGREEN TERRACE",
])
def test_known_contact_details(written):
    text, _ = redact(f"Reach the parent at {written} on weekdays.", known=fx.family())
    gone(text, "555-0134", "5550134", "555.0134", "555 0134", "jane.doe", "evergreen")
    assert "on weekdays" in text


def test_everyday_word_names_only_match_when_capitalised():
    known = KnownEntities(children=[KnownPerson(role="child", first="May", last="Hill", dob=date(2019, 5, 1))])
    text, _ = redact("May shall attend school. Either parent may pick up the child on the hill in May Hill's name.",
                     known=known)
    assert text.startswith("[CHILD_1] shall attend school.")
    assert "parent may pick up" in text and "on the hill" in text


def test_ocr_misread_of_a_known_name_is_still_covered():
    words = [Word(t, (10 + 40 * i, 10, 45 + 40 * i, 20)) for i, t in enumerate(
        ["Custody", "to", "Jone", "D0e", "and", "Emna", "in", "June"])]
    page = build_page(0, words, "ocr", 600, 800)
    hits = KnownMatchers(fx.family()).find(page)
    covered = {page.text[h.start:h.end] for h in hits}
    assert {"Jone", "Emna"} <= covered and "June" not in covered  # everyday words are never fuzzy-matched


# -------------------------------------------------------------------- patterns

@pytest.mark.parametrize("line, secret", [
    ("Her SSN is 123-45-6789 as stated.", "123-45-6789"),
    ("Social Security Number: 123 45 6789", "6789"),
    ("SSN xxx-xx-6789 on file", "6789"),
    ("Call (916) 555-0177 after 5 PM.", "555-0177"),
    ("Tel 916.555.0177", "0177"),
    ("TELEPHONE NO.: 555-0177", "555-0177"),
    ("Write to someone.else@mail.example.org today.", "someone.else"),
    ("Exchanges at 12 Oak Street, Apt 3, Davis, CA 95616 each week.", "oak street"),
    ("She lives at 4821 N. Maple Ave.", "maple"),
    ("Mail to P.O. Box 4410 please.", "4410"),
    ("Springfield, IL 62704 is the mailing city.", "62704"),
    ("ZIP CODE: 95814", "95814"),
    ("Driver's license number: D1234567", "D1234567"),
    ("CA DL B7654321 was shown.", "B7654321"),
    ("Account number: 000123456789", "000123456789"),
    ("Card 4111 1111 1111 1111 was charged.", "4111"),
    ("Routing no. 121000358", "121000358"),
    ("CASE NUMBER: 24FL01234", "24FL01234"),
    ("Case No. FL-23-004512 is related.", "004512"),
    ("Filed under BD654321.", "BD654321"),
    ("State Bar No. 234567", "234567"),
    ("(SBN 234567)", "234567"),
    ("DOB: 07/14/1985", "07/14/1985"),
    ("Date of birth: July 14, 1985", "1985"),
    ("born on 14 July 1985", "1985"),
    ("Birthdate 7/14/85", "7/14/85"),
])
def test_patterns_without_any_known_values(line, secret):
    text, _ = redact(line)
    gone(text, secret)
    assert LABEL_RE.search(text)


def test_schedule_content_is_kept():
    keep = [
        "Respondent has the 1st, 3rd and 5th weekends from Friday at 6:00 PM to Sunday at 6:00 PM.",
        "Every Wednesday from 3:00 PM to 8:00 PM starting January 10, 2025.",
        "Child support of $650.00 per month, due on the 1st.",
        "Form FL-311 and FL-341 are attached; see item 4 of 12.",
        "SUPERIOR COURT OF CALIFORNIA, COUNTY OF SACRAMENTO",
        "Thanksgiving in odd years; Christmas Eve at 6pm to Christmas Day at 6pm.",
        "Family Code section 3011 and 3020 apply. The court finds 2 children, ages 6 and 4.",
        "Summer break: June 15, 2025 through August 10, 2025, week on / week off.",
    ]
    text, result = redact(*keep)
    assert text.split("\n") == keep
    assert not result.labels.entries


# --------------------------------------------------------------- context names

@pytest.mark.parametrize("line, names, label", [
    ("PETITIONER: MARIA ELENA GARCIA", ["maria", "garcia"], "[PETITIONER]"),
    ("RESPONDENT: Tomas Garcia Jr.", ["tomas", "garcia"], "[RESPONDENT]"),
    ("OTHER PARENT/PARTY: Rosa Delgado", ["rosa", "delgado"], "[OTHER_PARTY]"),
    ("Plaintiff: Maria Garcia   Defendant: Tomas Garcia", ["maria", "tomas", "garcia"], "[PETITIONER]"),
    ("ATTORNEY FOR (name): Maria Garcia", ["maria", "garcia"], "[OTHER_PERSON_1]"),
    ("NAME: Priya Raman", ["priya", "raman"], "[ATTORNEY_1]"),
    ("JUDICIAL OFFICER: Samuel Ortiz", ["samuel", "ortiz"], "[JUDGE_1]"),
    ("Before the Honorable Samuel Ortiz, Dept. 12.", ["samuel", "ortiz"], "[JUDGE_1]"),
    ("Hon. Samuel Ortiz presiding.", ["samuel", "ortiz"], "[JUDGE_1]"),
    ("Judge Ortiz ordered mediation.", ["ortiz"], "[JUDGE_1]"),
    ("Commissioner Dana Whitfield heard the matter.", ["dana", "whitfield"], "[JUDGE_1]"),
    ("The child sees Dr. Lena Kovacs weekly.", ["lena", "kovacs"], "[OTHER_PERSON_1]"),
    ("Her therapist, Lena Kovacs, will report.", ["lena", "kovacs"], "[OTHER_PERSON_1]"),
    ("Counselor: Lena Kovacs", ["lena", "kovacs"], "[OTHER_PERSON_1]"),
    ("Visits are supervised by Bao Nguyen at the center.", ["bao", "nguyen"], "[OTHER_PERSON_1]"),
    ("Name of supervisor: Bao Nguyen", ["bao", "nguyen"], "[OTHER_PERSON_1]"),
    ("The paternal grandmother Ruth Castellano may transport.", ["ruth", "castellano"], "[OTHER_PERSON_1]"),
    ("Child's name: Mateo Garcia", ["mateo", "garcia"], "[CHILD_1]"),
    ("The parties have one minor child, Mateo Garcia, born 4/9/2016.", ["mateo", "garcia", "4/9/2016"], "[CHILD_1]"),
    ("Mateo Garcia (DOB 4/9/2016) lives with Petitioner.", ["mateo", "garcia", "4/9/2016"], "[DOB_CHILD_1]"),
    ("Maria Garcia, Petitioner, and Tomas Garcia, Respondent, agree.", ["maria", "tomas", "garcia"], "[RESPONDENT]"),
    ("Petitioner Maria Garcia appeared.", ["maria", "garcia"], "[PETITIONER]"),
    ("Maria Garcia v. Tomas Garcia", ["maria", "tomas", "garcia"], "[RESPONDENT]"),
    ("In re the Marriage of Maria Garcia and Tomas Garcia", ["maria", "tomas", "garcia"], "[OTHER_PERSON_2]"),
    ("Counsel Priya Raman, Esq. appeared.", ["priya", "raman"], "[ATTORNEY_1]"),
    ("Priya Raman, Esq. for Petitioner.", ["priya", "raman"], "[ATTORNEY_1]"),
    ("FIRM NAME: Raman & Lowell LLP", ["raman", "lowell"], "[FIRM_1]"),
    ("STREET ADDRESS: 88 Harbor Blvd Floor 2", ["harbor"], "[ADDRESS_1]"),
    ("Printed name: Maria Garcia", ["maria", "garcia"], "[OTHER_PERSON_1]"),
])
def test_unknown_people_found_from_context(line, names, label):
    text, _ = redact(line)
    gone(text, *names)
    assert label in text, text


def test_signature_block_and_children_table_and_caption_block():
    text, _ = redact(
        "ATTORNEY OR PARTY WITHOUT ATTORNEY (Name, State Bar number, and address):",
        "Priya Raman (SBN 301122)",
        "Raman & Lowell LLP",
        "88 Harbor Blvd, Floor 2, Oakland, CA 94607",
        "TELEPHONE NO.: (510) 555-0111",
        "Child's name    Date of birth    Age",
        "a. Mateo Garcia    04/09/2016    8",
        "b. Sofia Garcia    11/30/2019    5",
        "2. Custody is requested as follows.",
        "Maria Garcia",
        "(TYPE OR PRINT NAME)",
    )
    gone(text, "raman", "lowell", "harbor", "301122", "555-0111", "mateo", "sofia", "garcia", "04/09/2016",
         "11/30/2019", "maria")
    for label in ("[ATTORNEY_1]", "[CHILD_1]", "[CHILD_2]", "[DOB_CHILD_1]", "[DOB_CHILD_2]", "[BAR_NUMBER_1]"):
        assert label in text, text
    assert "2. Custody is requested as follows." in text


def test_a_person_found_once_is_labelled_everywhere():
    text, _ = redact(
        "PETITIONER: MARIA GARCIA",
        "Child's name: Mateo Garcia",
        "Maria will collect Mateo from school. Ms. Garcia and GARCIA, MARIA are the same person.",
        "Before Hon. Samuel Ortiz. Judge Ortiz signed the order.",
    )
    gone(text, "maria", "mateo", "garcia", "ortiz")
    assert text.count("[JUDGE_1]") == 2 and "[JUDGE_2]" not in text
    assert "[PETITIONER] will collect [CHILD_1] from school." in text


def test_form_words_are_not_mistaken_for_names():
    lines = [
        "Respondent: Overnight visits every other week.",
        "Petitioner: Sole legal custody.",
        "ATTORNEY FOR (name): Petitioner",
        "Child Abduction Prevention Orders are attached.",
        "JUDGE OF THE SUPERIOR COURT",
        "Mother shall provide transportation. Father shall pay.",
        "Physical custody to: Petitioner Respondent Both jointly",
    ]
    text, result = redact(*lines)
    assert text.split("\n") == lines and not result.labels.entries


def test_local_ner_hook_is_pluggable():
    def detector(page, doc):
        return [Hit(doc, page.index, m.start(), m.end(), "PERSON", "context", role="other")
                for m in re.finditer(r"Zephyrine Quillfeather", page.norm)]

    context_layer.extra_detectors.append(detector)
    try:
        text, _ = redact("The neighbour Zephyrine Quillfeather was present.", "zephyrine quillfeather signed.")
    finally:
        context_layer.extra_detectors.remove(detector)
    gone(text, "zephyrine", "quillfeather")


# ---------------------------------------------------------------------- labels

def test_labels_are_stable_typed_and_role_preserving():
    text, result = redact(*fx.ORDER_TEXT, known=fx.family())
    assert fx.leaks_in(text) == []
    entries = result.labels.entries
    assert entries["PETITIONER"].value == "Jane Q. Doe" and entries["RESPONDENT"].value == "John R. Doe"
    assert entries["CHILD_1"].value == "Emma Rose Doe" and entries["CHILD_2"].value == "Liam James Doe"
    assert entries["DOB_CHILD_1"].iso == "2018-03-03" and entries["DOB_CHILD_2"].iso == "2020-12-25"
    assert entries["CASE_NUMBER"].value == fx.CASE_NUMBER
    assert entries["JUDGE_1"].value == fx.JUDGE and text.count("[JUDGE_1]") == 2
    assert entries["ATTORNEY_1"].value == fx.ATTORNEY
    assert text.count("[PETITIONER]") == 3 and text.count("[CHILD_1]") == 2
    # what the AI needs is untouched
    for keep in ("first, third and fifth weekends", "Friday at 6:00 PM", "$650 per month", "February 1, 2025",
                 "COUNTY OF SACRAMENTO", "Thanksgiving shall alternate", "State of California"):
        assert keep in text


def test_parents_are_parent_a_and_b_when_roles_are_not_in_the_document():
    text, result = redact("Jane Doe has the children on weekdays and John Doe on weekends.", known=fx.family())
    assert text == "[PARENT_A] has the children on weekdays and [PARENT_B] on weekends."
    assert result.labels.get("[PARENT_B]").value == "John Doe"


def test_same_value_gets_the_same_label_across_documents():
    a = docx("PETITIONER: MARIA GARCIA", "CASE NUMBER: 24FL09999", "Phone (510) 555-0111")
    b = docx("Maria Garcia requests orders in case 24FL09999.", "Call 510-555-0111.", "GARCIA, MARIA signed.")
    result = redact_documents([(a, DOCX), (b, DOCX)])
    one, two = (d.text() for d in result.documents)
    assert "[PETITIONER]" in one and "[CASE_NUMBER]" in one and "[PHONE_1]" in one
    assert two == "[PETITIONER] requests orders in case [CASE_NUMBER].\nCall [PHONE_1].\n[PETITIONER] signed."


def test_map_and_errors_never_print_values(caplog):
    caplog.set_level(logging.DEBUG)
    _, result = redact(*fx.ORDER_TEXT, known=fx.family())
    shown = repr(result) + repr(result.labels) + repr(list(result.labels.entries.values())) + caplog.text
    assert fx.leaks_in(shown) == []
    assert "spans by type" in caplog.text


# ------------------------------------------------------------------ rehydration

def test_rehydration_gives_back_exactly_the_original_values():
    _, result = redact(*fx.ORDER_TEXT, known=fx.family())
    answer = {
        "form_type": "ORDER", "form_state": "CA", "case_number": "[CASE_NUMBER]",
        "petitioner_name": "[PETITIONER]", "respondent_name": "[RESPONDENT]",
        "children": [{"name": "[CHILD_1]", "birth_date": "[DOB_CHILD_1]", "age": None},
                     {"name": "[CHILD_2]", "birth_date": "[DOB_CHILD_2]", "age": None}],
        "physical_custody": "petitioner", "legal_custody": "joint",
        "exchange_rules": {"exchange_start_address": "[ADDRESS_1]"},
        "supervised_visitation": {"required": True, "supervisor_name": "[OTHER_PERSON_2]"},
        "other_provisions": "[CHILD_1] continues therapy with Dr. [OTHER_PERSON_1]; call [PHONE_1].",
        "extraction_confidence": 0.9, "fields_needing_review": [],
    }
    data, review = result.rehydrate(answer)
    assert review == []
    assert data["case_number"] == "24FL01234"
    assert data["petitioner_name"] == "Jane Q. Doe" and data["respondent_name"] == "John R. Doe"
    assert data["children"] == [{"name": "Emma Rose Doe", "birth_date": "2018-03-03", "age": None},
                                {"name": "Liam James Doe", "birth_date": "2020-12-25", "age": None}]
    assert data["exchange_rules"]["exchange_start_address"] == "100 Main Street, Springfield, CA 94016"
    assert data["supervised_visitation"]["supervisor_name"] == "Karen Okafor"
    assert data["other_provisions"] == "Emma Rose Doe continues therapy with Dr. Alan Whitmore; call (415) 555-0134."
    assert not LABEL_RE.search(str(data))
    order = CustodyOrderExtraction(**data)  # parses exactly as before the change
    assert order.children[0].birth_date == date(2018, 3, 3) and order.case_number == "24FL01234"


def test_invented_and_illegible_labels_are_flagged_never_guessed():
    _, result = redact(*fx.ORDER_TEXT, known=fx.family())
    data, review = result.rehydrate({
        "petitioner_name": "[PETITIONER]",
        "other_party_name": "[OTHER_PERSON_9]",
        "children": [{"name": "[CHILD_7]", "birth_date": "[DOB_CHILD_7]"}],
        "child_support": {"start_date": "[DOB_3]", "notes": "pay [ATTORNEY_4] directly"},
        "mediation_details": "[ILLEGIBLE]",
        "abuse_details": "checkbox [X] and [sic] are not labels",
    })
    assert data["petitioner_name"] == "Jane Q. Doe"
    assert data["other_party_name"] == "[OTHER_PERSON_9]"          # unchanged, flagged
    assert data["children"] == [{"name": "[CHILD_7]", "birth_date": None}]  # a date field becomes null
    assert data["child_support"] == {"start_date": None, "notes": "pay [ATTORNEY_4] directly"}
    assert data["mediation_details"] is None
    assert data["abuse_details"] == "checkbox [X] and [sic] are not labels"
    assert review == ["other_party_name", "children", "child_support", "mediation_details"]


def test_a_known_child_that_never_appeared_is_not_a_valid_label():
    _, result = redact("Emma Doe stays with Jane Doe.", known=fx.family())
    data, review = result.rehydrate({"children": [{"name": "[CHILD_1]"}, {"name": "[CHILD_2]"}]})
    assert data["children"][0]["name"] == "Emma Doe"
    assert data["children"][1]["name"] == "[CHILD_2]" and review == ["children"]


# -------------------------------------------------------------- outbound check

def test_outbound_check_blocks_a_planted_miss(monkeypatch):
    """If a detector silently missed something, the last check still refuses to send."""
    from app.services.doc_redaction import pipeline

    monkeypatch.setattr(pipeline, "pattern_hits", lambda page, doc=0: [])
    with pytest.raises(OutboundLeakError) as err:
        redact("The mother's SSN is 123-45-6789 and her phone is (415) 555-0134.")
    assert err.value.counts and "123" not in str(err.value) and "123" not in repr(err.value.counts)

    monkeypatch.undo()
    monkeypatch.setattr(KnownMatchers, "find", lambda self, page, doc=0: [])
    with pytest.raises(OutboundLeakError) as err:
        redact("Emma stays with her mother on weekdays.", known=fx.family())
    assert list(err.value.counts) == ["known:PERSON"]


def test_payload_guard_refuses_raw_documents_foreign_images_and_planted_text():
    _, result = redact(*fx.ORDER_TEXT, known=fx.family())
    result.guard([{"type": "text", "text": result.documents[0].text()}, "Extract the order."])
    with pytest.raises(DocRedactionError):
        result.guard([{"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": "AA=="}}])
    with pytest.raises(DocRedactionError):
        result.guard([{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "AA=="}}])
    with pytest.raises(OutboundLeakError):
        result.guard([{"type": "text", "text": "Please also note that Emma Rose Doe was born 3/3/2018."}])
    with pytest.raises(OutboundLeakError):  # a value only the context layer found
        result.guard(["The supervisor is Karen Okafor."])


def test_pattern_scan_ignores_labels_themselves():
    text, _ = redact(*fx.ORDER_TEXT, known=fx.family())
    assert not scan_patterns(text)
    assert not scan_patterns(" ".join(f"[{name}]" for name in (
        "CASE_NUMBER", "DOB_1", "DOB_CHILD_2", "SSN_1", "PHONE_3", "ID_1", "ACCOUNT_2", "ZIP_1", "ADDRESS_4",
        "BAR_NUMBER_1", "EMAIL_1")))


def test_plain_page_offsets_round_trip():
    page = plain_page(0, "José “Pepe” García\nlives here")
    assert len(page.norm) == len(page.text) and "Jose" in page.norm and "Garcia" in page.norm
    assert page.text[page.starts[2]:].startswith("García")


def test_known_places_are_removed_but_everyday_phrases_are_not():
    known = KnownEntities(addresses=["Lincoln Elementary", "at school", "Police station"])
    text, _ = redact("Pick up at school on Fridays; Lincoln Elementary closes at 3:00 PM. Meet at the police station.",
                     known=known)
    assert text == "Pick up at school on Fridays; [ADDRESS_1] closes at 3:00 PM. Meet at the police station."
