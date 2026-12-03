# Accreditation and criterion review

| | |
|---|---|
| Requirement IDs | ACC-1, ACC-2, ACC-3, ACC-4, AI-2, AI-3 |
| Phase | Frontend: 0–1, 4 (import), 5 (live review) · Backend: 4 (standards import), 5 (AI evaluation and review), 8 (self-study) |
| Status | Frontend: built (live frameworks, readiness, AI verdict review; samples in demo mode) · Backend: framework import, AI evaluation and human review built; self-study not built (phase 8) |
| Owner roles | Read: all staff roles and External Reviewer. Review AI verdicts: QA Director, Dean, Program Coordinator. Approve self-study: QA Director, Dean. |

## Purpose
Shows how ready each accreditation framework is, criterion by criterion. Each AI verdict is backed by a verified quote, and a person decides before the verdict counts.

## User flows
Signed in, the screens show the university's imported frameworks. In demo mode (no session) they show the labelled sample frameworks and keep reviews in the browser.

1. **Framework list** (`/accreditation`):
   - **Signed in:** the imported framework versions, each with criteria count, import date and **readiness**, and an **Open** link.
   - QA Directors and University Admins can **Import framework** from a JSON file (format below). Importing the same code and version again is refused; each new version is kept alongside the old.
   - **Demo mode:** the sample framework cards, labelled as sample data.
2. **Framework page** (`/accreditation/<framework id>`):
   - Readiness, how many criteria are reviewed and how many AI verdicts are waiting.
   - **Evaluate all criteria with AI** (Review right): queues one evaluation per criterion; the page refreshes until all are done.
   - **Standards** tab: criteria grouped by standard. Each shows its status as icon plus label (Met, Partly met, Missing, Unclear; ACC-2), linked evidence, and whether an AI verdict is waiting or an evaluation is running.
   - **Mock review** tab (ACC-4): findings from criteria that are partly met (minor), missing (major) or unclear (observation).
3. **Criterion review** (`/accreditation/<framework id>/<criterion id>`) (AI-2, AI-3):
   1. The AI verdict appears in a dashed "AI suggestion" frame with the verdict, confidence, exact quote, reasoning and the stored source passage it came from.
   2. The quote was checked word for word against that passage by the worker. Verified quotes are highlighted in the passage. Otherwise the verdict is **Unclear** with a warning (rule 3.5), and the model's own verdict is kept for the record.
   3. The reviewer accepts, changes (choosing a verdict) or rejects. Changing or rejecting needs a note. If a newer verdict arrived meanwhile, the decision is refused until the reviewer has read it.
   4. Without an AI verdict, the reviewer can still record a verdict with **Change verdict**, or ask for an evaluation.
   5. Each decision is a new entry in **Decision history**, sets the criterion's status, updates readiness and writes an audit entry.
4. **Self-study** (ACC-3, demo mode only until phase 8): one narrative per criterion; `EV-001` codes become citation links.

Readiness weights met as 1 and partly met as 0.5, by criterion weight. A criterion's status comes only from its latest human review and is **Unclear** until someone decides: an AI verdict alone never counts (rule 3.2.8).

## Frontend
- Routes: `app/(app)/accreditation/page.tsx`, `[frameworkId]/page.tsx`, `[frameworkId]/[criterionId]/page.tsx`. A UUID that is not a sample framework renders the live screens when signed in.
- Live components (`features/accreditation/components/`): imported-frameworks, import-framework-dialog, live-framework-detail, live-standards-tree, live-criterion-review, review-history
- Shared with demo mode: verdict-suggestion-panel, verdict-review-form (calls the API through `onSubmit` when live), criterion-status-badge, mock-review
- Demo components: framework-cards, framework-detail, standards-tree, criterion-review, self-study-editor, self-study-section-list
- Data: `use-imported-frameworks.ts`, `use-live-framework.ts`, `use-live-criterion.ts` (both refresh every 3 s while an evaluation runs); types in `live-types.ts`; `live-utils.ts` maps live records onto the shapes the readiness score, mock reviewer and suggestion panel already use
- Logic: `utils.ts` (`readinessScore`, `verifyQuote`, `checkSuggestion`, `applyReviews`, `splitAroundQuote`)
- Demo data: `data.ts` (frameworks), `verdicts.ts` (AI suggestions). NCAAA-5.1 is a deliberate paraphrase, so the failed-verification path is visible in the demo. Reviews live in the client store (`lib/store/actions/accreditation.ts`).
- Permissions: `canReview` (evaluate and decide), `canAdminister` (import), `canEdit`, `canApprove`
- States: loading (`aria-busy`), not found, error with retry, evaluating, evaluation failed with code, no verdict, outdated verdict, read-only
- i18n: `lib/i18n/{en,ar}/accreditation.ts` (`imported`, `live`, `verdict` blocks)

## Backend
### Built (phase 4): framework import (ACC-1)
- **Endpoints** (`api/app/routers/frameworks.py`; details in `docs/API_CONTRACT.md`):
  - `GET /v1/frameworks`: every imported version with its criteria. Any signed-in user can read it.
  - `POST /v1/frameworks`: import one version. Needs the Administer right. Audited as `frameworkImported`.
- **Import format** (JSON; also `python -m app.cli import-framework FILE.json [--university demo]`):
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
- **Tables** (migration `0003`): `frameworks` and `criteria`, with row-level security. A criterion belongs to its framework by `(university_id, framework_id)`.
- **Seed**: `seed-demo` imports the five sample frameworks from `api/app/seed/frameworks.json`, the same data as `features/accreditation/data.ts`, into the demo university.
- **Frontend**:
  - `features/accreditation/components/imported-frameworks.tsx` and `import-framework-dialog.tsx`
  - `features/accreditation/use-imported-frameworks.ts`
  - Evidence links pick criteria from these frameworks.
- **Tests**: `api/tests/test_evidence.py::test_frameworks_import_versioned_and_isolated` (versions, duplicate refusal, duplicate criterion codes, another university sees nothing, faculty refused).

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

### Not built
- Self-study storage and approval: `GET/PUT /v1/self-study/sections/{criterionId}`, `POST .../approve` (phase 8)

## AI behaviour
Retrieve, evaluate, verify, review (2-architecture.md 2.5); full detail in [ai-evaluation.md](ai-evaluation.md).
- **Retrieve:** the criterion's nearest chunks from each document's latest ready version in the university, plus the best two chunks of every evidence document a person accepted for the criterion. Documents a person rejected for it are left out.
- **Evaluate:** temperature 0, response schema `{ status, passage, quote, rationale, confidence }`, document text fenced as untrusted.
- **Verify:** the quote must appear word for word in a passage that was offered, otherwise the verdict becomes `unclear`. No passages means `missing` without a model call.
- **Review:** nothing counts toward readiness until a reviewer accepts or changes it.

## Tests
- Unit: `frontend/tests/unit/accreditation.spec.ts` (quote verification, readiness weights, review application, mock-review findings, framework versions) and `accreditation-live.spec.ts` (live ids, readiness with unreviewed criteria, stored quote check shown as is)
- End to end: `frontend/tests/e2e/accreditation.spec.ts` (demo mode)
- API: `api/tests/test_evaluation.py`:
  - status only from human reviews; accept, change and reject rules; outdated verdict and no verdict refused
  - evaluation queued once per criterion with identifiers only; faculty refused
  - another university gets 404 for frameworks, criteria, evaluations and reviews, and sees no usage
  - deleting evidence deletes its verdicts and keeps the decision
- API: `api/tests/test_evidence.py::test_frameworks_import_versioned_and_isolated`
- Worker: `worker/tests/test_ai_jobs.py`, `test_pipeline.py` (see [ai-evaluation.md](ai-evaluation.md))
- Stack: `frontend/scripts/stack-ai-check.mjs` evaluates the seeded HEC framework from the screen and records a review

## Known limits and next steps
- Evaluation runs only when a reviewer asks for it. New evidence does not re-evaluate criteria by itself; **Evaluate again** does.
- Reasoning is written in English, also for Arabic evidence. Quotes stay in the original language.
- The self-study tab and its approval workflow come with the self-study backend (phase 8).
- Gaps (`gap` text) exist only in the sample data; live criteria show the verdict rationale instead.
