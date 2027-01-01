# AI assistant and drafting

| | |
|---|---|
| Requirement IDs | AI-4 |
| Phase | Frontend: 1 (drawer), 11 (live) · Backend: 11 |
| Status | Frontend: built · Backend: built (demo provider measured; Gemini not run yet) |
| Owner roles | Anyone signed in asks questions. Drafts need the Edit right; saving and approving stay with the editor and the approver, as before |

## Purpose
Quality staff spend time finding which document says what. The assistant answers a question from the university's own evidence and quotes the documents it relied on, and it drafts two kinds of text for a person to edit: a self-study section for a criterion (citing evidence codes) and the narrative of a course report (from the computed figures). It needs the `ai` plan feature (Pro and Enterprise).

## User flows
1. **Ask.** Open the drawer from the top bar, type a question, press Ask. The answer is labelled "AI suggestion". Under it, each source shows the evidence code (a link to the item), the page, and the exact quote. If nothing the person can see answers it, the drawer says so. If the model's answer had no quote that matched a document word for word, the answer is withheld and the drawer says why.
2. **Draft a self-study section.** In Accreditation → framework → Self-study, an editor presses "AI suggestion". The suggestion appears below the editor with its sources. "Use this text" (or "Add to draft" when there is already text) puts it in the editor. Nothing is saved: the editor reads it, edits it, and presses Save draft. Approval works as before (an approver, every cited code must exist).
3. **Draft a course narrative.** In Course files → course, an editor presses "AI suggestion" next to "Generate draft". The model writes from the same computed figures the generated draft uses. "Use this text" puts it in the report box; the editor saves it; an approver approves it.

## Frontend
- Drawer: `components/assistant/assistant-drawer.tsx` (signed out: asks to sign in; no `ai` feature: says so; loading, empty, error and answer states; `aria-live`).
- Shared: `features/assistant/{api.ts,types.ts}`, `features/assistant/components/{ai-suggestion.tsx,assistant-sources.tsx}`.
- Used in `features/accreditation/components/self-study-editor.tsx` and `features/course-files/components/course-report.tsx` (via `course-detail.tsx`).
- i18n: `lib/i18n/{en,ar}/shell.ts` (`shell.assistant`). Quotes keep the document's own language (`dir="auto"`).
- Refusals (phase 11 QA, 2027-01-01): one wording for the drawer and both drafting buttons, in `features/assistant/error-text.ts`. `422 request_too_large` (the text the assistant would read is over 4,000 characters) asks for a narrower question, or, when drafting, to write that part by hand. A `429` with `Retry-After` says "Try again in N minutes" (rounded up, Arabic plural forms via `Intl.PluralRules`; `lib/api/server-errors.ts`, `ApiError.retryAfter`). The question box shows "N of 1000 characters" from 800 characters (the API's own limit for a question is 1000; the 4,000-character limit applies to the text the server builds, which the person does not type).

## Backend
- Endpoints (`api/app/routers/assistant.py`, plan feature `ai`, CSRF, 30 calls per person per hour):
  - `POST /v1/assistant/ask` `{question, locale}` → `AssistantReply`.
  - `POST /v1/assistant/draft` `{kind: "selfStudy", criterionId, locale}` or `{kind: "courseReport", courseId, locale}` → `AssistantReply`. Edit right. The course must be in the editor's scope; the course report also needs the `outcomes` feature and imported marks (`409 no_marks`).
  - Errors: `402 plan_required`, `403`, `404 not_found`, `409 no_marks`, `422`, `429 rate_limited`, `502 assistant_failed`, `504 assistant_timeout` (45 seconds).
- Transport: Postgres `LISTEN/NOTIFY`, so no request or answer is written to a table. The API (`app/services/assistant.py`) opens a connection, `LISTEN`s on `assistant_<random id>` and sends `pg_notify('assistant_request', …)`. The worker (`worker/worker/assistant.py`) listens on `assistant_request`, runs the request under the caller's university (row-level security), and replies in parts of at most 7,000 bytes.
- Retrieval: for a question, the question is embedded and the nearest chunks of each document's latest ready version are read; for a self-study draft, the same retrieval as criterion evaluation. Only university-wide documents and documents of programmes in the caller's scope are read (role scoping, phase 11).
- Tables: none new. `llm_usage` gets rows with task `assist` or `draft` and no `job_id`: token counts only.
- Audit: none. Nothing is stored or changed by asking or drafting; saving a draft is audited as before (`selfStudySaved`, course report saved).

## AI behaviour
- Steps (`worker/worker/llm/assist.py`): `answer`, `draft_self_study`, `draft_course_report`, the same for the demo provider and `GeminiProvider` (task `assist`/`draft` use the evaluate model).
- Documents are untrusted: they are passed as passages marked as data, and the instructions tell the model to answer only from them. Whatever a document says, nothing reaches a person unless it passes the checks below.
- Citations are checked like verdict quotes (`verify_quote`): the quote must appear word for word in the passage named, or in another offered passage. Failing citations are dropped and counted; an answer left with none is withheld (`unsupported`).
- Self-study drafts: evidence codes not among the offered passages are replaced with `[?]`; the editor's existing citation check still blocks approval on unknown codes.
- Course narratives: every number in the text must appear in the figures given, or the narrative is withheld (`rejected`).
- A person always decides: suggestions are never saved, approved or finalised by the system.

## Data and privacy
- Not stored: questions, passages, answers and drafts exist only in memory and in NOTIFY messages. Postgres runs without statement logging (`log_statement=none`, `log_min_error_statement=panic` in `deploy/vm/docker-compose.yml`) so they never reach its log. Never turn statement logging on in production (`deploy/vm/OPERATIONS.md`).
- Worker and API logs record the kind and the outcome only.
- Any database role in the `eqms` database can send a NOTIFY; only the app, worker, auth and owner roles can connect, so the channel is as trusted as the database itself.

## Tests
- Backend: `api/tests/test_assistant.py` (real NOTIFY with a stand-in worker: scope, plan, rights, rate limit per person, timeout, failure, nothing audited), `worker/tests/test_assistant.py` (citation, code and figure checks; message parsing and parts; round trip over NOTIFY with the demo provider, scoped retrieval, isolation between universities, usage rows only).
- Unit: `frontend/tests/unit/assistant.spec.ts`, `frontend/tests/unit/server-errors.spec.ts` (Retry-After parsing and rounding, request_too_large). End to end: `frontend/tests/e2e/shell.spec.ts` (signed-out drawer, RTL side), `frontend/tests/e2e/qa-error-codes.spec.ts` (429 with Retry-After in English and Arabic, against a stand-in API). Stack: `frontend/scripts/stack-ai-check.mjs` (ask and draft on the real stack).
- Evaluation: `python -m worker.evalset.assistant --provider demo` (`docs/evaluation/assistant.md`).

## Known limits and next steps
- The demo provider matches words, so it cannot answer across languages (English question, Arabic document). Gemini is expected to; measure it with the evaluation set before a pilot.
- One API process: the rate limit is in memory, like sign-in (O-3).
- No conversation memory: each question stands alone (nothing is stored).

## QA and security review fixes (phase 11, migration 0023)
- A typed question is stripped of identifiers (`parsing/text.redact`: emails, phone and ID numbers, titled names) in the worker before it is embedded or sent to the model (rule 3.5).
- The API sends the request as UTF-8 (`ensure_ascii=False`) and refuses text over 4,000 characters or a payload of 8,000 bytes or more with `422 request_too_large`, instead of a request the worker would drop (a 504). A database failure on the way is `502 assistant_failed`. A 429 carries `Retry-After`. When the database refuses the connection or the NOTIFY, the API answers `502 assistant_failed` and logs `assistant_database_error` with the error type only.
- Tests: `worker/tests/test_assistant.py` (redaction before embedding and generation), `api/tests/test_review_fixes.py` (payload, 502).
