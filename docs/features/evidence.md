# Evidence library

| | |
|---|---|
| Requirement IDs | EVD-1, EVD-2, AI-1 (extraction input), AI-3, rule 3.4 (upload limits), rule 3.5 (identifier stripping) |
| Phase | Frontend: 0–1, 4 and 5 · Backend: 4 (files, text), 5 (AI summary and tag suggestions) |
| Status | Frontend: built · Backend: built (upload, versions, text extraction and OCR, links, deletion, AI summary and criterion suggestions) |
| Owner roles | Upload, version, link, decide tags and delete: QA Director, Dean, Program Coordinator, Faculty. Read only: External Reviewer, University Admin. |

## Purpose
One place for every document that proves a criterion. Each file is uploaded once, versioned, linked to many criteria, tracked for expiry, and turned into clean text (English and Arabic, OCR for scans) for AI evaluation.

## User flows
1. **Browse**: a table with code, title, type, processing status, version, expiry state and pending tag count.
   - Filters cover search, type, program, expiry and pending suggestions.
   - The table pages after 10 rows.
2. **Deep link**: `/evidence?id=EV-001` opens a record directly. Every citation in the app uses this. A code is never given twice: after a deletion the next upload takes a new number, so an old citation of the deleted record keeps showing as missing (QA bug #1; `evidence_code_counters`, migration 0024).
3. **Upload** (EVD-1):
   1. Accepted files are PDF, DOCX, XLSX and scans (JPG, PNG, TIFF), up to 20 MB. The browser checks first.
   2. The server checks again from the file's bytes, not its name. A renamed executable or an HTML page called `.pdf` is refused with "The file content does not match its type".
   3. The record appears as **Queued**, then **Extracting text**, then **Ready** or **Failed**. Failed records show the reason, for example "the file is damaged, encrypted or unreadable". The list refreshes every 3 seconds while anything is processing.
4. **Language and OCR**:
   - Each record shows the detected language: English, Arabic, or Arabic and English. It shows "Not detected yet" before processing.
   - It notes when the text came from OCR of a scan.
5. **Extracted text** (signed in): **Show extracted text** displays what the worker read, page by page, with emails, phone numbers and ID numbers already replaced. It exists to check parsing and OCR quality.
6. **Criteria** (EVD-2, AI-3):
   - Editors link a document to any criterion of an imported framework. One file can support many criteria.
   - After text extraction the AI suggests criteria the document supports (phase 5). They appear as **AI suggestion** tags with a confidence, to accept or reject. A rejected suggestion is never offered again for that document.
   - Every decision is audited. Rejected suggestions are kept.
7. **AI summary** (AI-1, signed in): what the AI read the document as (summary, likely document type, academic year, topics) in an "AI suggestion" frame. It never changes the record's own fields. The screen shows while the analysis is queued or running, and says so if it failed.
8. **New version** (EVD-2): uploading a new file keeps the full history and processes the new file.
9. **Delete**: needs confirmation. It removes the file, every version, the extracted text, its vectors and AI summary, the links, and every AI verdict quoting it. It is audited.

In demo mode (no session) the same screen runs on the client store. It starts empty, with a simulated 1.5 s processing step and no AI suggestions. Programme is typed, with programmes already used offered as suggestions. An empty library says "No evidence yet. Upload a document to get started."; "No evidence matches these filters." appears only when documents exist and the filters hide them.

## Frontend
- Route: `app/(app)/evidence/page.tsx`. The view is wrapped in `Suspense` because it reads search params.
- Components (`features/evidence/components/`):
  - evidence-view, evidence-table, evidence-detail, evidence-tags
  - evidence-link-picker (live): criteria from imported frameworks
  - evidence-text (live): extracted text, with `dir="auto"` per block for Arabic and English
  - evidence-analysis (live): the AI summary
  - evidence-versions, processing-badge, evidence-filter-bar, upload-evidence-dialog (stays open and shows the server's reason on failure)
- Data: `features/evidence/use-evidence-data.ts` reads the API when signed in and the store in demo mode. Uploads are multipart (`apiRequest(..., { form })`). The list refreshes while text extraction or the AI analysis runs.
- Logic: `features/evidence/filter.ts`, `utils.ts` (expiring within 30 days), `validation.ts` (type and size)
- Demo writes: `lib/store/actions/evidence.ts`
- Permissions: `canEdit` hides every write control.
- States covered: loading (`aria-busy`), empty, error with retry, processing, failed with reason, read-only.
- i18n: `lib/i18n/{en,ar}/evidence.ts`, including the `errors` block for processing failure codes.

## Backend
- **Endpoints** (`api/app/routers/evidence.py`): see `docs/API_CONTRACT.md`.
  - `GET /v1/evidence`, `GET /v1/evidence/{code}`, `GET /v1/evidence/{code}/text`
  - `POST /v1/evidence` (multipart)
  - `POST /v1/evidence/{code}/versions` (multipart)
  - `DELETE /v1/evidence/{code}`
  - `POST /v1/evidence/{code}/tags`, `PATCH /v1/evidence/{code}/tags/{tagId}`
- **Upload checks** (`api/app/services/files.py`):
  - The extension must be in the allowlist.
  - The bytes must match it: `%PDF-`, JPEG, PNG and TIFF signatures, or a zip that holds `word/document.xml` or `xl/workbook.xml`.
  - Zip archives over 5,000 entries or 200 MB expanded are refused.
  - Size is limited by `MAX_UPLOAD_MB` (20). Caddy caps request bodies at 25 MB.
- **Storage**:
  - Files go to the `evidence-files` volume at `/data/files/<university_id>/<random uuid>`, written to a temporary name and renamed.
  - The uploaded name is only a label. The volume is read-only for the worker and never served by web.
- **Codes**: `EV-001` onward, per university, allocated under a per-university advisory lock.
- **Worker job** `process_document` (`worker/worker/jobs/process_document.py`, payload `{version_id}` only):
  1. **Detect** the kind again from the bytes (`parsing/sniff.py`).
  2. **Extract** (`parsing/extract.py`):
     - PDF text layers with pdfium.
     - PDF pages with under 25 characters of text are OCR'd. The embedded scan is OCR'd at its own resolution, because resampling hurts Arabic.
     - DOCX paragraphs and tables in reading order.
     - XLSX rows per sheet.
     - Images and multi-page TIFFs through OCR.
  3. **OCR** (`parsing/ocr.py`):
     - Tesseract with `ara+eng`. A page that comes back overwhelmingly Arabic is read again with `ara` alone, because the combined model turns some Arabic words into Latin noise.
     - At most `OCR_CONCURRENCY` (2) processes run at once, one thread each, with a 180 s timeout.
     - Image data goes through stdin and stdout only.
  4. **Clean** (`parsing/text.py`):
     - Unicode NFKC normalization, which folds the Arabic presentation forms found in PDF text layers.
     - Invisible bidi and zero-width characters and tatweel are removed.
     - Brackets mirrored in right-to-left text layers are restored.
  5. **Strip identifiers** (rule 3.5): emails, international and local phone numbers, IBANs, Emirates ID, Pakistan CNIC, any 9+ digit run (Saudi ID or iqama, Qatar QID), since phase 5 names that follow a title (Dr., Prof., Mr., Ms., Engr., الدكتور, الأستاذ, المهندس, السيد, د.), and since phase 11 names on labelled lines ("Prepared by:", "Name:", "إعداد:", "الاسم:") and next to signature rules. Arabic-Indic digits are matched too. Only redacted text is ever stored or sent to a model.
  6. **Detect the language**: Arabic or Latin letters at 85% or more give `ar` or `en`; anything else is `mixed`.
  7. **Chunk**: paragraph-aligned pieces of up to 1,500 characters, each keeping its page number.
  8. **Store**: chunks for the version, plus status, language, OCR flag, page count, character count and redaction count. In the same transaction an `analyse_document` job is queued (phase 5: vectors, AI summary and criterion suggestions; see [ai-evaluation.md](ai-evaluation.md)).
- **Limits**: 300 pages, 60 scanned pages, 20,000 spreadsheet rows, 40 million rendered pixels per page, 60 million pixels per image. Each failure is a code (`too_many_pages`, `file_unreadable` and so on) and is never retried. Unexpected errors retry, and the version is marked `processing_failed` after the last attempt.
- **Tables** (migration `0003_evidence_and_standards.py`):
  - `documents`, `document_versions`, `chunks`, `evidence_links`
  - Children reference parents by `(university_id, id)`, so the database refuses cross-university links.
  - Phase 5 (migration `0004`): `chunks.embedding` and `embedding_model`; `document_versions.analysis_status`, `analysis_error`, `extraction`, `analysed_at`. The worker may insert `suggested` links with source `ai`; it never changes an existing link.
- **Tenant isolation**:
  - Row-level security on every table.
  - The API runs in `tenant_session()`; the worker connection is scoped to the job's university.
  - Another university's document, tag or criterion returns 404.
- **Audit**: `evidenceUploaded`, `evidenceVersioned`, `evidenceDeleted`, `evidenceLinked`, `tagAccepted`, `tagRejected`. Details carry the version number and file kind, never text.
- **Deletion** (EVD-3): one `DELETE` statement cascades to versions, chunks and links; the files are removed after commit. Backups expire within 3 days (phase 6, `deploy/vm/OPERATIONS.md`). "Delete my data" also deletes every document the person created ([settings.md](settings.md)).

## Expiry reminders (phase 6)
- Every day at 07:00 (`eqms-reminders.timer`, `deploy/vm/scripts/reminders.sh`), `python -m app.cli send-expiry-reminders` emails each active uploader whose documents expire within 30 days (`REMINDER_DAYS`). It sends one email per person listing code, title and date, in English and Arabic, with a link to Evidence.
- Each document is reminded once per expiry date (`documents.expiry_reminded_for`, migration 0006). A new version with a new date gets a new reminder. Expired documents and suspended or deleted uploaders get none.
- It runs as `eqms_app` one university at a time, so row-level security applies. Output and logs are counts only.
- Test: `api/tests/test_reminders.py`.
- Limit: the "Evidence expiry" switch in Settings, Notifications is not stored on the server yet, so every uploader gets reminders.

## Data and privacy
- Held: the file, its display name, uploader name, and the redacted text chunks.
- Logs and job results carry counts and codes only, never text. Tesseract's stderr is discarded.
- Names after a title, on labelled lines and in signature blocks are removed; names in running text are not (see limits).

## Tests
- Worker:
  - `worker/tests/test_ai_jobs.py`: text extraction queues the analysis; the analysis stores vectors, the AI summary and suggested links (see [ai-evaluation.md](ai-evaluation.md)).
  - `worker/tests/test_parsing.py` (17 tests): each synthetic sample (English and Arabic text PDF, English PNG scan, Arabic scanned PDF, mixed DOCX, XLSX) gives its phrases, language and OCR flag. Also:
    - OCR character accuracy: at least 0.95 for English, at least 0.75 for Arabic
    - identifier shapes, mirrored brackets, language detection, chunk limits
    - kind detection from content, zip bombs, page limits, corrupt files
  - `worker/tests/test_process_document.py` (4 tests): Arabic and English stored as chunks; unsupported files fail with a code; another university's version is not found; the worker cannot write another university's chunks.
  - Samples: `worker/tests/make_samples.py`, committed to `samples/evidence/`.
- API: `api/tests/test_evidence.py` (9 tests):
  - upload stores the file and queues a job with identifiers only
  - type, content, size and field checks
  - the Edit right and CSRF are required
  - cross-university reads and writes give 404; codes are per university
  - versions; deletion removes rows, text and files
  - criterion links are audited and stay inside the university
  - text per page
- End to end: `frontend/tests/e2e/evidence.spec.ts` (demo mode)
- Stack: `frontend/scripts/stack-evidence-check.mjs` (phase 4 exit test):
  - uploads the six samples, one through the screen
  - waits for the worker, then checks language, OCR flag, every key phrase, and that no identifier is left
  - checks the Arabic extracted text on screen and links a criterion
  - checks the framework list
  - checks that a disguised file is refused, and deletes everything

### Exit test result (2026-12-03, local stack, demo provider)
| File | Language | OCR | Key phrases | Seconds from upload to ready |
|---|---|---|---|---|
| en-policy.pdf | en | no | 2/2 | 1.2 |
| ar-minutes.pdf | ar | no | 3/3 | 2.1 |
| en-scan.png | en | yes | 3/3 | 3.0 |
| ar-scan.pdf | ar | yes | 3/3 | 2.8 |
| mixed-syllabus.docx | mixed | no | 2/2 | 1.4 |
| kpi-dataset.xlsx | mixed | no | 2/2 | 2.4 |

Worker memory peak with 20 scans across 10 threads (OCR concurrency 2) was 196 MiB, against a 1 GB limit. The 20 scans took 5.5 s.

## Role scoping (phase 11)
- Everyone reads every record, as before. A record can be filed under a programme: when the typed programme is exactly the code or name of one programme the uploader sees, the upload sends its `programId` (`features/evidence/utils.ts`, `matchProgramId`); otherwise the record is university-wide.
- Changing a record (new version, delete, tag decisions, links) is open to whole-university roles, the uploader, everyone for university-wide records, and people whose programmes include the record's programme. Others get `404 not_found`, and the screen hides the change buttons (`canChange: false`).
- Uploading is never scoped: Evidence is on every plan, and Basic has no programmes.

## Known limits and next steps
- **Arabic OCR**: it uses Debian's fast Tesseract model (similarity 0.87 to the source on the synthetic scan). The `tessdata_best` model was measured in phase 11 and not adopted: the gain was within noise and it adds a 12.6 MB external download ([redaction.md](../evaluation/redaction.md)). Re-measure with real-looking scans before the pilot, and have an Arabic reader check results (rule 3.5, data rules 1.6).
- **Name stripping** (phase 11): labelled lines and signature blocks in English and Arabic, on top of the shapes and titles. Measured recall on the synthetic set: 79% English, 86% Arabic. Names in running text are not removed. The limits are in [redaction.md](../evaluation/redaction.md).
- **Mixed-direction text layers**: punctuation can land at the visual end of a line. Example: "[email] :للتواصل" for "للتواصل: [email]". Quotes in phase 5 are matched against this same stored text, so verification still works.
- **Names**: names in running text and attendee lists stay (rule-based stripping, see above). A statistical name detector would be a new dependency; it is needed before real data unless an owner accepts the measured recall (data rules 1.6).
- **Images inside DOCX** are not OCR'd.
- **AI suggestions** use the document's first 24,000 characters and the 12 nearest criteria.
- **Planned work**:
  - Done in phase 6: expiry reminder emails (below), backup expiry and the full deletion proof ([settings.md](settings.md)).
