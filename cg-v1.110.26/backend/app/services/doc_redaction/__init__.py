"""De-identification of court documents before AI extraction. See docs/DOC_REDACTION.md."""
from .model import (DocRedactionError, KnownEntities, KnownPerson, OcrUnavailableError, OutboundLeakError,
                    RedactionDisabledError, UnreadableDocumentError)
from .pages import find_tessdata, ocr_available
from .pipeline import RedactedDocument, RedactionResult, redact_documents
from .rehydrate import rehydrate

PROMPT_RULES = """PRIVACY LABELS: personal details in this document have been replaced before you see it.
- In the text they appear as labels in square brackets, for example [PETITIONER], [RESPONDENT], [PARENT_A],
  [PARENT_B], [OTHER_PARTY], [CHILD_1], [DOB_CHILD_1], [DOB_1], [ADDRESS_1], [PHONE_1], [EMAIL_1],
  [CASE_NUMBER], [JUDGE_1], [ATTORNEY_1], [OTHER_PERSON_1], [SURNAME_1], [FIRM_1], [ZIP_1], [SSN_1],
  [ACCOUNT_1], [ID_1], [BAR_NUMBER_1]. In the page images the same details are covered by black boxes
  (the label may be printed on the box).
- A label stands for one real value. When a field needs that value, copy the label exactly as written,
  brackets included (a child's name -> "[CHILD_1]", that child's birth date -> "[DOB_CHILD_1]",
  the case number -> "[CASE_NUMBER]"). The same label always means the same value.
- Never guess, complete, translate or invent the name, date, address or number behind a label or a black
  box, and never make up a label that does not appear in the document.
- [ILLEGIBLE] marks text that could not be read. Treat it as missing.
- If a personal value is needed but has no label and cannot be read, use null and add the field to
  fields_needing_review.
- Everything else (schedule dates, times, days of the week, checkboxes, amounts, court and county names)
  is as written in the document: extract it exactly."""

__all__ = [
    "DocRedactionError", "KnownEntities", "KnownPerson", "OcrUnavailableError", "OutboundLeakError",
    "RedactionDisabledError", "UnreadableDocumentError", "RedactedDocument", "RedactionResult",
    "redact_documents", "rehydrate", "find_tessdata", "ocr_available", "PROMPT_RULES",
]
