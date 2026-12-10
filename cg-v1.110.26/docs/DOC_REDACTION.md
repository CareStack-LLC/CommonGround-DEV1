# Court-document redaction before AI extraction

Phase 1. Owner: backend. Code: `backend/app/services/doc_redaction/`.

When a parent or court professional uploads a custody order or a court form,
we use Claude (Anthropic) to read it into structured fields. Before this
change the whole document went to the AI. Now the AI gets a **de-identified
copy**: personal details are replaced by labels, the AI answers with the
labels, and our server puts the real values back.

The label-to-value map exists only in memory, inside the one extraction call.
It is never sent, never stored and never logged.

This lowers what the AI vendor receives. It is not anonymisation in a legal
sense (see "Limits").

## Which paths are covered

| Path | Code | What is sent now |
|---|---|---|
| Parent uploads a court order (PDF, photo, Word) | `schedule_v2.py` -> `CustodyExtractionService.extract_parent_upload` / `extract_document` | Labelled text + redacted page images |
| Court portal: custody agreement PDF | `court.py` `/agreements/upload/{case_id}` -> `extract_from_pdf` | Labelled text + redacted page images |
| Court portal: FL-300 / FL-311 intake | `court.py` `/cases/extract-from-forms` -> `services/court_form_extraction.py` | Labelled text + redacted page images of both forms (one shared label map). The PDFs themselves are no longer sent |

The pypdf form-field fallback on the FL-300 / FL-311 path is local and is unchanged.

Not covered yet (phase 2): see the end of this file.

## How it works

1. **Read the page locally.** Digital PDFs: PyMuPDF words with their
   rectangles (filled form fields are flattened into the page first). Scans,
   photos and pages with no usable text layer: OCR on our own server
   (Tesseract, run inside PyMuPDF). No cloud OCR.
2. **Detect** personal values in three layers:
   - **Known values** from the family's records: parents' and children's names
     (first, last, full, "LAST, FIRST", initial + last; case, spacing and
     punctuation tolerant), children's birth dates in the common written forms,
     parents' phones, emails and addresses, exchange locations, school name,
     the stored case number, and the attorney / judge / therapist names we hold.
     Loaded by `family_context.py`. On scanned pages a word one letter away
     from a known name is treated as that name. Matching ignores case,
     accents and apostrophe / dash variants (' ’ ʼ ` - – —). Each name word
     also matches alone, including each half of a hyphenated or apostrophised
     surname, and a partial match covers the whole word. A known address
     matches spelled-out or abbreviated (West / W., Boulevard / Blvd,
     Apartment / Apt / #, California / CA), as the street line alone, and by
     its ZIP, house number (4+ digits) and street name.
   - **Patterns**: SSN, phone, email, street address, PO box, a ZIP (or ZIP+4)
     after a state name or abbreviation, long numbers written in groups, driver licence / ID numbers, account and card numbers, court
     case numbers, state bar numbers, and dates labelled as a birth date.
   - **Context** for people we do not know: values after form labels
     (PETITIONER:, RESPONDENT:, OTHER PARENT/PARTY:, ATTORNEY FOR, NAME:,
     FIRM NAME:, STREET ADDRESS:, JUDICIAL OFFICER:, Child's name:, CASE
     NUMBER:), titles (Hon., Judge, Commissioner, Dr., Mr., Ms.), role words
     (therapist, counselor, supervisor, "supervised by", grandmother ...),
     "Name, Petitioner", "Name, Esq.", "Name, born ...", minor-children tables,
     signature blocks ("(TYPE OR PRINT NAME)") and the attorney caption block.
     A person found once is then labelled everywhere else in the document set.
     `context.extra_detectors` is a hook for an optional local NER model; none
     is installed.
3. **Label.** Same real value, same label, across pages and across the
   FL-300 + FL-311 pair: `[PETITIONER]`, `[RESPONDENT]` (or `[PARENT_A]` /
   `[PARENT_B]` when the document does not say who is who), `[OTHER_PARTY]`,
   `[CHILD_1]`, `[DOB_CHILD_1]`, `[DOB_1]`, `[JUDGE_1]`, `[ATTORNEY_1]`,
   `[OTHER_PERSON_1]`, `[SURNAME_1]`, `[FIRM_1]`, `[ADDRESS_1]`, `[ZIP_1]`,
   `[PHONE_1]`, `[EMAIL_1]`, `[CASE_NUMBER]`, `[SSN_1]`, `[ACCOUNT_1]`,
   `[ID_1]`, `[BAR_NUMBER_1]`. `[ILLEGIBLE]` marks scanned text that could
   not be read.
4. **Redact the page images.** The AI still needs the image to read
   checkboxes. On a copy of the page each detected rectangle is removed
   (PyMuPDF redaction: the text and the image pixels underneath are deleted)
   and painted black, with the label printed on the box when it fits. Ink that
   no word accounts for (signatures, handwriting, stamps) is also covered;
   small marks such as a ticked box are left. Only PNG renders of these pages
   are sent, never the file.
5. **Check before sending (fail closed).** The outbound text, and the text
   re-read from the redacted PDF, are scanned again for every known value,
   every pattern and every value in the label map. That includes each known
   or learned name word on its own, the ZIP / house number / street name of
   known addresses, and phones, case numbers, SSNs and account numbers in
   any grouping (digits only, spaces, dashes). Each box is sampled to
   confirm it is black. The final message is checked once more
   (`RedactionResult.guard`), which also refuses raw PDF blocks and any image
   it did not produce. Any hit: nothing is sent.
6. **Rehydrate.** Labels in the model's JSON answer are replaced with the
   real values (whole fields and inside longer text). Birth-date labels come
   back as `YYYY-MM-DD`, so `CustodyOrderExtraction` parses as before. A label
   that is not in the map (the model made it up) is never guessed: a date
   field becomes null, other text is left as it is, and the field is added to
   `fields_needing_review`.

## What stays in the document

Schedule dates and times, days of the week, holidays, checkbox text, amounts
(for example child support), form numbers, and the **court and county name**
and court branch. A court or county is not personal data, and the extraction
needs the county. A city on its own also stays. Street addresses are removed
wherever they appear, the court's included. ZIP codes are removed.

## Fail-closed rules

The document is **not sent** and the upload ends with a message asking for
manual entry when:

- OCR is needed and not installed (`ocr_not_installed`);
- a scanned page reads badly: too few words, too many junk tokens, too few
  ordinary words, or too much ink that OCR did not turn into words
  (`ocr_no_text`, `ocr_low_quality`, `ocr_low_confidence`, `ocr_low_coverage`).
  One bad page stops the whole document;
- the PDF is encrypted or cannot be opened, or its form fields cannot be flattened;
- the outbound check finds anything (`text_check`, `redacted_pdf_check`, `payload_check`);
- a redaction box did not render black (`box_not_drawn`);
- the family's known values cannot be loaded (`known_values_unavailable`);
- `DOC_REDACTION_ENABLED=false`.

What the user sees: the upload's `extraction_status` is `failed` and
`extraction_error` holds the message, for example "We couldn't read this scan
safely, so it was not sent for AI reading. Please enter the details by hand."
On the FL-300 / FL-311 path the local form-field fallback still runs; if it
finds nothing the response is `success: false`, `extraction_method: "manual"`
with the same message.

Logs carry reason codes and counts by type only. Never values, never document text.

## Settings

`DOC_REDACTION_ENABLED` (default `true`). Setting it to `false` turns AI
reading of court documents **off**. It does not send documents unredacted.
There is no setting, in any environment, that does.

## OCR

- OCR runs in-process through PyMuPDF's built-in Tesseract. Only the language
  data is needed: `eng.traineddata`.
- Docker / production: `tesseract-ocr-eng` is installed in
  `backend/Dockerfile` (data lands in `/usr/share/tesseract-ocr/5/tessdata`).
  The build fails if the file is missing.
- The data folder is found from `TESSDATA_PREFIX` or the usual system paths
  (`pages.find_tessdata`). Check a host with:
  `python -c "from app.services.doc_redaction import find_tessdata; print(find_tessdata())"`.
- PyMuPDF's OCR gives no per-word confidence. Page quality is judged from
  junk tokens, the share of ordinary words, and unread ink (`pages.py`,
  thresholds at the top of the file).
- Cost: about 2 seconds of CPU per scanned page. Redaction runs in a worker
  thread, one document at a time per process.

## Limits (read before relying on this)

- **Without known values, an unlinked nickname gets through.** On the
  FL-300 / FL-311 path nothing is known about the family. Every name word
  learned from a caption, label, birth cue ("Name (born ...)", "Name, DOB"),
  role word or quoted nickname ("Bartholomew "Bart" O'Rourke") is then
  removed everywhere. A nickname that never appears next to a detected name
  ("Zozo" for a child only ever written as "Zoe ...") cannot be learned and
  reaches the AI. With the family's known values (including preferred names)
  this does not happen.
- **Unknown third-party names are best effort.** A name is found only if we
  hold it, or if a label, title, role word or table gives it away. A
  grandparent, new partner or teacher named in the middle of a sentence with
  no such cue will reach the AI, in the text and in the image. Detection is
  strongest for the family's own names and for the standard forms.
- **The content of the order still goes to the AI.** "[CHILD_1] attends weekly
  therapy" or an abuse allegation is sent, without the identity. Combined with
  the county, court and dates, a determined reader could still narrow down a
  family. This is pseudonymisation.
- **Handwriting.** On scans, handwriting that OCR turns into nothing or into
  an oddly shaped token is covered. Handwriting that OCR reads as a
  plausible-looking word (but not the right one) can stay visible in the image
  unless it follows a form label such as PETITIONER:. Hand-filled scanned
  forms are the weakest case.
- **OCR misreads.** A misread of a known name is caught when it is one letter
  off; larger misreads are not.
- **Photos.** Skewed or dim phone photos often fail the quality check and are
  refused. That is intended.
- **Over-redaction.** A capitalised phrase after a role word or a label can be
  taken for a name, and a street-like phrase for an address. The cost is a
  field the parent fills in by hand.
- **Names that are everyday words** ("May", "Will", "Park") are matched only
  when capitalised.
- **One label per person.** "Emma" and "Emma Rose Doe" share `[CHILD_1]`; a
  sentence that used the first name comes back with the fullest form written
  in the document. A surname used alone ("the Doe children") gets `[SURNAME_n]`.
- **Ages are not computed** from a redacted birth date; `age` is filled only
  when the document states it.
- English / US formats only (dates as month-day-year, US phones, addresses, ZIPs).
- Only the first 20 pages (parent upload), 10 (court agreement upload) or 12
  per form (FL-300 / FL-311) are processed; later pages are not sent.
- Word files: body paragraphs only, as before.

## Tests

`backend/tests/unit/test_doc_redaction_detection.py` (rules, labels,
rehydration, outbound check) and `test_doc_redaction_leaks.py` (the complete
outbound payload of each call site, pixel checks of the redacted pages,
fail-closed cases). Documents are synthetic, built in
`doc_redaction_fixtures.py`. Tests that need OCR skip with a reason when the
language data is absent; CI installs it.

## Not covered yet (phase 2)

These still send document or conversation text to Anthropic as written:

- Agreement builder: `POST /agreements/{id}/aria/upload` extracts the full
  text of an uploaded existing agreement (`services/document_text_extractor.py`)
  for the ARIA agreement chat (`services/aria_agreement.py`), and
  `services/agreement.py` (agreement text to structured terms).
- ARIA paralegal intake: `services/aria_paralegal.py` (the conversation) and
  `services/form_extraction.py` (conversation to FL-form fields).
- Quick Accord drafting: `services/aria_quick_accord.py`.
- Professional tools: `services/professional/aria_analyzer_service.py`
  (message analysis). The professional OCR module
  (`services/professional/ocr_service.py`) tracks documents and corrections
  and does not call an AI today.
- ARIA message moderation, kids' chat checks and call monitoring are out of
  scope here; they are described in `docs/ARIA3.md` and `docs/legal/SUBPROCESSORS.md`.
