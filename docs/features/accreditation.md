# Accreditation and criterion review

| | |
|---|---|
| Requirement IDs | ACC-1, ACC-2, ACC-3, ACC-4, AI-2, AI-3 |
| Phase | Frontend: 0–1, 4 (import), 5 (live review), 10 (frameworks from the Super Admin) · Backend: 4 (standards import), 5 (AI evaluation and review), 8 (self-study), 10 (REG-1) |
| Status | Frontend: built (live frameworks, readiness, AI verdict review, self-study; samples in demo mode) · Backend: frameworks (imported per regulator since phase 10), AI evaluation and human review built; self-study built (phase 8) |
| Owner roles | Read: all staff roles and External Reviewer. Review AI verdicts: QA Director, Dean, Program Coordinator. Write self-study: Edit right (QA Director, Dean, Programme Coordinator, Faculty). Approve self-study: QA Director, Dean. |

## Purpose
Shows how ready each accreditation framework is, criterion by criterion. Each AI verdict is backed by a verified quote, and a person decides before the verdict counts.

## User flows
Frameworks are the university's own records, so every screen needs a session. Without one, the list asks you to sign in; no sample frameworks ship.

1. **Framework list** (`/accreditation`):
   - **Signed in:** the framework versions switched on for the university (heading "Your frameworks"), each with criteria count, import date and **readiness**, and an **Open** link.
   - Since phase 10 the zircomium Super Admin decides which frameworks a university uses (REG-1, [regulators.md](regulators.md)). Nobody inside a university imports frameworks; a link leads to the **Regulator** page, which shows the university's regulators and their rule documents.
   - **No session:** an empty state asking you to sign in.
2. **Framework page** (`/accreditation/<framework id>`):
   - Readiness, how many criteria are reviewed and how many AI verdicts are waiting.
   - **Evaluate all criteria with AI** (Review right): queues one evaluation per criterion; the page refreshes until all are done.
   - **Standards** tab: criteria grouped by standard. Each shows its status as icon plus label (Met, Partly met, Missing, Unclear; ACC-2), linked evidence, and whether an AI verdict is waiting or an evaluation is running.
   - **Mock review** tab (ACC-4, live since phase 11): **Run mock review** asks the API (`GET /v1/frameworks/{id}/mock-review`) for the questions an external reviewer would ask, from the framework's actual weaknesses. Rule-based, no AI, nothing stored. Per criterion it checks:
     - the latest human decision: missing → "not met" (major), partial → "partly met" (minor), none or unclear → "undecided" (observation)
     - no accepted evidence link (major); a linked evidence record past its expiry date (minor, naming the codes)
     - the self-study: no section (minor), a draft (observation), no evidence code cited (observation)
     - an AI verdict waiting for a person, and evidence changed since the last AI evaluation (observations)

     Each criterion with a question is listed with its most serious severity and its questions, worded in the reader's language (the API sends rule codes only). The summary counts criteria by severity; **Ready for submission** means no major finding. Each criterion links to its review page.
3. **Criterion review** (`/accreditation/<framework id>/<criterion id>`) (AI-2, AI-3):
   1. The AI verdict appears in a dashed "AI suggestion" frame with the verdict, confidence, exact quote, reasoning and the stored source passage it came from.
   2. The quote was checked word for word against that passage by the worker. Verified quotes are highlighted in the passage. Otherwise the verdict is **Unclear** with a warning (rule 3.5), and the model's own verdict is kept for the record.
   3. The reviewer accepts, changes (choosing a verdict) or rejects. Changing or rejecting needs a note. If a newer verdict arrived meanwhile, the decision is refused until the reviewer has read it.
   4. Without an AI verdict, the reviewer can still record a verdict with **Change verdict**, or ask for an evaluation.
   5. Each decision is a new entry in **Decision history**, sets the criterion's status, updates readiness and writes an audit entry.
4. **Self-study** tab (ACC-3), on the framework page:
   1. Pick a criterion. The list shows each section as not started, draft or approved.
   2. Write the narrative (20,000 characters at most) and cite evidence by its code, for example EV-001. Citations are listed under the text and link to the Evidence Library.
   3. **Save draft** (Edit right). A cited code with no evidence record is marked "not found".
   4. **Approve section** (Approve right). Refused while the text is unsaved, empty (`section_empty`) or cites a missing code (`citation_missing`, fields `citation:<code>`).
   5. Saving changed text after approval returns the section to draft. An approved section is therefore always the text that was approved.
   6. Who saved and who approved, with dates, are shown. Both are audited (`sectionSaved`, `sectionApproved`), with counts only, never the text.

Readiness weights met as 1 and partly met as 0.5, by criterion weight. A criterion's status comes only from its latest human review and is **Unclear** until someone decides: an AI verdict alone never counts (rule 3.2.8).

## Frontend
- Routes: `app/(app)/accreditation/page.tsx`, `[frameworkId]/page.tsx`, `[frameworkId]/[criterionId]/page.tsx`. Framework and criterion pages accept only UUIDs and need a session; anything else is not found.
- Live components (`features/accreditation/components/`): imported-frameworks, live-framework-detail, live-standards-tree, live-criterion-review, review-history
- Shared: verdict-suggestion-panel, verdict-review-form (calls the API through `onSubmit`), criterion-status-badge, mock-review (phase 11: calls the API; wording in `review.ts` `questionText`)
- Self-study: self-study-section-list, self-study-editor; data `use-self-study.ts`; citation rule `self-study.ts` (`citationCodes`, the same `EV-` plus 3 to 6 digits as the API)
- Data: `use-imported-frameworks.ts`, `use-live-framework.ts`, `use-live-criterion.ts` (both refresh every 3 s while an evaluation runs); types in `live-types.ts`; `live-utils.ts` maps live records onto the shapes the readiness score and suggestion panel already use
- Logic: `utils.ts` (`readinessScore`, `verifyQuote`, `checkSuggestion`, `applyReviews`, `splitAroundQuote`)
- Permissions: `canReview` (evaluate and decide), `canEdit`, `canApprove`
- States: loading (`aria-busy`), not found, error with retry, evaluating, evaluation failed with code, no verdict, outdated verdict, read-only
- i18n: `lib/i18n/{en,ar}/accreditation.ts` (`imported`, `live`, `verdict` blocks)

## Backend
### Built (phase 4, changed in phase 10): frameworks (ACC-1)
- **Endpoints** (`api/app/routers/frameworks.py`; details in `docs/API_CONTRACT.md`):
  - `GET /v1/frameworks`: the versions switched on for the university, with their criteria. Any signed-in user can read it.
  - `POST /v1/frameworks` was removed in phase 10 (`405`). Framework versions are imported per regulator by the Super Admin (`POST /v1/platform/regulators/{id}/frameworks`, audited `frameworkTemplateImported`) and switched on per university (`frameworkActivated`). `frameworkImported` stays in old audit logs.
- **Import format** (JSON; the console's **Import framework version**, or `python -m app.cli import-framework FILE.json --regulator CODE`):
  ```json
  {
    "code": "hec-psg-2023",
    "name": "HEC PSG-2023",
    "body": "Higher Education Commission, Pakistan",
    "version": "2023.1",
    "criteria": [{ "code": "HEC-1.1", "standard": "Governance", "title": "Vision and mission approved", "weight": 2 }]
  }
  ```
  - Codes are letters, digits, `.`, `_` and `-`, up to 60 characters.
  - Criterion codes must be unique within the file, with 1 to 1,000 criteria.
  - `weight` is 0 to 100 and defaults to 1.
  - The same `code` and `version` imported twice gives `409 framework_version_exists`.
- **Tables** (migration `0003`): `frameworks` and `criteria`, with row-level security. A criterion belongs to its framework by `(university_id, framework_id)`. Migration `0010` adds `frameworks.template_id`, `frameworks.active` and `criteria.active`; a restrictive policy hides inactive rows from university sessions.
- **Seed**: `seed-demo` imports the five sample frameworks from `api/app/seed/frameworks.json` as framework versions of their regulators, and switches them on for the demo universities that follow those regulators.
- **Frontend**:
  - `features/accreditation/components/imported-frameworks.tsx` (the import dialog moved to the console: `features/platform/components/import-framework-dialog.tsx`)
  - `features/accreditation/use-imported-frameworks.ts`
  - Evidence links pick criteria from these frameworks.
- **Tests**: `api/tests/test_evidence.py::test_frameworks_come_only_from_allocated_regulators` (no import from inside a university, another university sees nothing); versions, duplicate refusal and isolation of regulators in `api/tests/test_regulators.py`.

### Built (phase 5): AI evaluation and human review (ACC-2, AI-2, AI-3)
- **Endpoints** (details in `docs/API_CONTRACT.md`):
  - `GET /v1/frameworks` and `GET /v1/frameworks/{id}`: criteria now carry `status`, `evidenceIds`, `awaitingReview` and `evaluating`.
  - `POST /v1/frameworks/{id}/evaluate` and `POST /v1/criteria/{id}/evaluate`: queue evaluations (Review right). A criterion already queued or running is skipped. Returns `202 { queued, alreadyRunning }`.
  - `GET /v1/criteria/{id}`: criterion, framework, latest verdict with its source passage, review history, evaluation state.
  - `POST /v1/criteria/{id}/reviews` (Review right): `{ decision, finalStatus?, note, verdictId? }`. Errors: `422 invalid_request` (note missing for change or reject, no status for change), `409 no_verdict`, `409 verdict_outdated`.
  - `GET /v1/ai/usage` (Administer right): calls, failures, tokens and average latency per task and model, last 30 days.
- **Tables** (migration `0004_ai_evaluation.py`):
  - `verdicts`: written by the worker. `status` after the quote check and `suggested_status` as the model said, plus quote, rationale, confidence, cited document, chunk and page, passages read, provider and model. A verdict quotes document text, so it is deleted with the document it cites.
  - `criterion_reviews`: append-only for the API (no update or delete grant). A review keeps `ai_status` and outlives a deleted verdict (`verdict_id` is set to null), because the decision and its audit entry stand.
  - Both have row-level security; children reference parents by `(university_id, id)`.
- **Worker**: job `evaluate_criterion` (see [ai-evaluation.md](ai-evaluation.md)).
- **Tenant isolation**: another university's framework or criterion is a 404 for reads, evaluations and reviews; retrieval runs inside the job's university.
- **Audit**: `evaluationRequested` (criterion count) and `verdictReviewed` (decision, final status, AI status, verified). Never the note or the quote.

### New evidence since the last evaluation (phase 11)
- Criteria carry `newEvidence`: true when the criterion has an AI verdict and, after the latest one, an evidence link was accepted or a new version of a linked document finished processing (`criterion_states` in `services/evaluation.py`).
- The standards tree shows a **New evidence** badge; the review page explains it next to **Evaluate again**. Nothing is evaluated automatically: a person with the Review right starts the evaluation, which keeps AI cost and the human-review rule (AI-3) under people's control.
- A criterion never evaluated shows no flag (there is nothing to compare with). The flag clears when a newer verdict arrives.
- Test: `api/tests/test_workflows.py::test_new_evidence_since_the_last_evaluation_is_flagged`.

### Self-study (phase 8)
- Routes (`api/app/routers/quality.py`): `GET/PUT /v1/criteria/{id}/self-study`, `POST /v1/criteria/{id}/self-study/approve`, `GET /v1/frameworks/{id}/self-study` (status per section). Full details in `docs/API_CONTRACT.md`.
- Service: `services/self_study.py`
- Table (migration 0008): `self_study_sections`, one per criterion, with row-level security. Citations are stored as the list of codes found in the text.
- Delete my data: the person's name as saver or approver is replaced by "Deleted user".

## AI behaviour
Retrieve, evaluate, verify, review (2-architecture.md 2.5); full detail in [ai-evaluation.md](ai-evaluation.md).
- **Retrieve:** the criterion's nearest chunks from each document's latest ready version in the university, plus the best two chunks of every evidence document a person accepted for the criterion. Documents a person rejected for it are left out.
- **Evaluate:** temperature 0, response schema `{ status, passage, quote, rationale, confidence }`, document text fenced as untrusted.
- **Verify:** the quote must appear word for word in a passage that was offered, otherwise the verdict becomes `unclear`. No passages means `missing` without a model call.
- **Review:** nothing counts toward readiness until a reviewer accepts or changes it.

## Tests
- Unit: `frontend/tests/unit/accreditation.spec.ts` (quote verification, readiness weights, review application, a mock-review question in every language for every rule, framework versions) and `accreditation-live.spec.ts` (live ids, readiness with unreviewed criteria, stored quote check shown as is)
- End to end: `frontend/tests/e2e/accreditation.spec.ts` (demo mode)
- API: `api/tests/test_evaluation.py`:
  - status only from human reviews; accept, change and reject rules; outdated verdict and no verdict refused
  - evaluation queued once per criterion with identifiers only; faculty refused
  - another university gets 404 for frameworks, criteria, evaluations and reviews, and sees no usage
  - deleting evidence deletes its verdicts and keeps the decision
- API: `api/tests/test_evidence.py::test_frameworks_come_only_from_allocated_regulators`
- Worker: `worker/tests/test_ai_jobs.py`, `test_pipeline.py` (see [ai-evaluation.md](ai-evaluation.md))
- API: `api/tests/test_quality.py::test_self_study_cites_evidence_and_needs_an_approver` (save, citation check, approval, reopening on change, permissions, isolation)
- Unit: `frontend/tests/unit/quality.spec.ts` (citation rule)
- API: `api/tests/test_risks.py::test_mock_review_asks_about_actual_weaknesses` (phase 11): an empty criterion asks about evidence, narrative and decision; the questions change as a draft, a citation, an approval and a decision are added; expired evidence names its code; ready only without a major finding; isolation
- Stack: `frontend/scripts/stack-loop-check.mjs` (phase 11) runs the mock review from the screen after approving a section and checks nothing is asked about that section
- Stack: `frontend/scripts/stack-ai-check.mjs` evaluates the seeded HEC framework from the screen and records a review
- Stack: `frontend/scripts/stack-loop-check.mjs` saves a section with a missing citation (approval blocked), fixes it and approves it

## Known limits and next steps
- Evaluation runs only when a reviewer asks for it. New evidence does not re-evaluate criteria by itself; **Evaluate again** does.
- Reasoning is written in English, also for Arabic evidence. Quotes stay in the original language.
- The self-study has no AI drafting yet, and no export to a submission document. Sections cite evidence by code only, not by page.
