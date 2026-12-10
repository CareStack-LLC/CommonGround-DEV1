"""Case numbers written the way other courts write them are removed even when
nothing is known about the family (the court-portal path)."""
import fitz
import pytest

from app.services.doc_redaction.pipeline import redact_documents


def _pdf(text: str) -> bytes:
    doc = fitz.open()
    page = doc.new_page(width=612, height=792)
    for i, line in enumerate(text.split("\n")):
        page.insert_text((40, 60 + 14 * i), line, fontsize=10)
    return doc.tobytes()


@pytest.mark.parametrize("line,secret", [
    ("Plaintiff: A        FC-D No. 1FDV-24-0000317", "0000317"),
    ("Docket No. FM-12-345678", "345678"),
    ("Cause No. 2024-DR-00815", "00815"),
    ("Index No.: 301554/2025", "301554"),
    ("In re the marriage, 3DCV-25-0001234 filed today", "0001234"),
])
def test_other_court_case_number_formats_are_removed(line, secret):
    res = redact_documents([(_pdf("FAMILY COURT\n" + line + "\nThe children alternate weeks."), "application/pdf")], None)
    text = res.documents[0].text()
    assert secret not in text
    assert "[CASE_NUMBER" in text
    assert "alternate weeks" in text
