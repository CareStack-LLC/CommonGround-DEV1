"""FL-300 / FL-311 intake for the court portal: de-identify, ask Claude, rehydrate.

The forms are never sent as PDFs. Both are de-identified with ONE label map
(the same person gets the same label in both forms), the model sees labelled
text plus redacted page images, and the real values are put back here.
See docs/DOC_REDACTION.md.
"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.services.doc_redaction import PROMPT_RULES, RedactionDisabledError, redact_documents

logger = logging.getLogger(__name__)

FORM_MODEL = "claude-sonnet-4-6"
MAX_PAGES_PER_FORM = 12

FORMS_PROMPT = """You are an expert at extracting structured data from California Judicial Council family law forms.

Extract the following information from the provided FL-300 (Request for Order) and optionally FL-311 (Child Custody Application) forms. You are given the de-identified text of each form and its page images.

""" + PROMPT_RULES + """

Return a JSON object with this exact structure:
{
    "case_number": "the [CASE_NUMBER] label, or null if there is none",
    "court_county": "string - the California county (written out in the form, not a label)",
    "filing_date": "string in YYYY-MM-DD format or null",
    "petitioner_name": "the petitioner's label, e.g. [PETITIONER]",
    "petitioner_email": "an [EMAIL_n] label or null",
    "petitioner_address": "the [ADDRESS_n] label(s) of the petitioner's address or null",
    "respondent_name": "the respondent's label, e.g. [RESPONDENT]",
    "respondent_email": "an [EMAIL_n] label or null",
    "respondent_address": "the [ADDRESS_n] label(s) of the respondent's address or null",
    "children": [
        {
            "name": "the child's label, e.g. [CHILD_1]",
            "date_of_birth": "the child's birth-date label, e.g. [DOB_CHILD_1], or null",
            "age": number or null
        }
    ],
    "legal_custody_request": "string describing legal custody arrangement requested",
    "physical_custody_request": "string describing physical custody arrangement requested",
    "visitation_schedule": "string describing visitation schedule if specified",
    "additional_requests": "string with any other requests or orders sought",
    "fields_needing_review": ["names of fields above you could not fill with confidence"]
}

Be precise and extract exactly what's in the forms. If information is not present or unclear, use null.
For children, extract all children listed in the forms.
"""


def _parse_json(text: str) -> Any:
    if "```json" in text:
        start = text.find("```json") + 7
        text = text[start:text.find("```", start)].strip()
    elif "```" in text:
        start = text.find("```") + 3
        text = text[start:text.find("```", start)].strip()
    return json.loads(text)


async def extract_case_forms(fl300: bytes, fl311: Optional[bytes] = None) -> Dict[str, Any]:
    """Extract case data from FL-300 (+ optional FL-311).

    Raises DocRedactionError when a form cannot be de-identified safely: in
    that case nothing has been sent and the caller falls back to local
    form-field extraction / manual entry."""
    from app.core.ai_clients import get_anthropic

    if not settings.DOC_REDACTION_ENABLED:
        raise RedactionDisabledError("disabled_by_setting")
    docs = [(fl300, "application/pdf")] + ([(fl311, "application/pdf")] if fl311 else [])
    # No case exists yet, so there are no known family values: detection
    # relies on patterns and form context here.
    redaction = await asyncio.to_thread(redact_documents, docs, None, max_pages=MAX_PAGES_PER_FORM)

    content: List[dict] = []
    titles = ["FL-300 (Request for Order)", "FL-311 (Child Custody and Visitation Application)"]
    for doc, title in zip(redaction.documents, titles):
        content.extend(doc.content_parts(heading=f"De-identified text of the {title} form:"))
        content.append({"type": "text", "text": f"Above: the {title} form (text and redacted page images)."})
    content.append({"type": "text", "text": FORMS_PROMPT})
    redaction.guard(content)  # fail closed; also refuses raw "document" blocks

    client = get_anthropic()
    response = await asyncio.to_thread(
        client.messages.create,
        model=FORM_MODEL,
        max_tokens=4096,
        messages=[{"role": "user", "content": content}],
    )
    data, review = redaction.rehydrate(_parse_json(response.content[0].text))
    if isinstance(data, dict):
        current = data.get("fields_needing_review")
        merged = list(current) if isinstance(current, list) else []
        data["fields_needing_review"] = merged + [f for f in review if f not in merged]
    return data
