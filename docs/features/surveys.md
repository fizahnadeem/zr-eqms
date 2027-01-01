# Surveys

| | |
|---|---|
| Requirement IDs | SUR-1 |
| Phase | Frontend: 1, 8 · Backend: 8 |
| Status | Built (phase 8). Signed in, the screen reads and writes the database through the API. Signed out it shows an empty state. One sample survey is seeded on the server for the demo university. |
| Owner roles | Read and see results: everyone in the university. Build, open, close and reopen: Edit right (QA Director, Dean, Programme Coordinator, Faculty). Respond: anyone with the link, without signing in. |

## Purpose
Collects feedback from students, alumni, employers and faculty in English, Arabic or Urdu. Results can become findings, so survey feedback feeds the closing-the-loop cycle ([audits.md](audits.md)).

## User flows
1. **Build** (`/surveys` → **New survey**):
   - A title in English, with optional Arabic and Urdu, plus the audience and an optional close date.
   - Questions are rating (1 to 5), single choice or open text, each required or optional.
   - Options are written one per line as `English | Arabic | Urdu`.
   - A live preview shows what respondents see. A missing translation falls back to English.
   - The builder marks what the API would refuse before saving: an English title and prompt, and at least two options for single choice.
2. **Share** tab:
   - **Open survey** gives the link `/respond/<token>`, shown in full with a copy button.
   - Questions are fixed once a survey is opened, so every stored answer matches the question it answered.
   - Status changes are draft → open, open → closed and closed → open.
3. **Respond** (`/respond/<token>`):
   - A form for phones (checked at 360 px), with a choice of English, العربية or اردو. Arabic and Urdu are laid out right to left.
   - Required answers are checked before sending.
   - A draft or unknown token is "not found", and nothing shows which of the two it was. A closed survey says it is closed and takes no answers.
4. **Results** tab:
   - Response count, also by language.
   - Count and percent per rating or option, and the mean rating (one decimal, rounded half up).
   - The newest 50 written answers.
   - **Raise a finding** (Edit right) opens a finding with this survey as its source.

## Privacy
A response stores the survey, the language, the answers and the time. It stores no name, email, IP address or session. The public routes are rate limited to 30 responses per client address per 15 minutes; the address is held in memory only. The address reaches the API from both the server-rendered link page and the browser proxy (`lib/api/forwarding.ts`, security review M1). A refused answer (429) tells the respondent to try again in a few minutes (`busy` in en, ar and ur), and a 429 on the link itself shows the shared "Too many requests" page instead of "not found". The public path learns the university from the token through the `survey_university()` database function, which ignores drafts. After that it reads and writes under row-level security like any other request.

## Frontend
- Routes: `app/(app)/surveys/page.tsx` → `features/surveys/components/surveys-view.tsx`; `app/respond/[token]/page.tsx` (server-rendered, `noindex`)
- Components: `survey-builder.tsx`, `survey-question-editor.tsx`, `survey-preview.tsx`, `survey-share.tsx`, `survey-results.tsx`, `result-bars.tsx`, `public-response-form.tsx`, `survey-question-field.tsx`
- Data: `features/surveys/use-surveys.ts` (`useSurveys`, `useSurveyResults`)
- Logic: `features/surveys/draft.ts` converts between the builder's fields and the API shape (`toDraft`, `toInput`, `parseOptions`, `draftProblems`)
- Respondent copy: `features/surveys/response-copy.ts` (en, ar, ur), kept apart from the staff dictionaries

## Backend
- Routes:
  - `api/app/routers/quality.py`: `GET/POST /v1/surveys`, `PUT /v1/surveys/{id}`, `POST /v1/surveys/{id}/status`, `GET /v1/surveys/{id}/results`
  - `api/app/routers/public_surveys.py`: `GET /v1/public/surveys/{token}`, `POST /v1/public/surveys/{token}/responses` (no session and no CSRF token)
  - Full details in `docs/API_CONTRACT.md`.
- Service: `services/surveys.py` (answer rules in `validate_answers`)
- Tables (migration 0008): `surveys`, `survey_responses`. Both have row-level security.
- Audit actions: `surveyCreated`, `surveyUpdated` (question count or status change). Responses are not audited one by one.

## Tests
- API: `api/tests/test_quality.py`:
  - three languages and anonymous answers, with a check of the response table's columns
  - answer rules, with no database
  - results (mean 3.7 from the test answers)
  - draft-only edits and status transitions
  - tenant isolation
- Frontend unit: `frontend/tests/unit/quality.spec.ts` (options parsing, round trip, builder problems)
- End to end: `frontend/tests/e2e/quality.spec.ts` (signed out; unknown links not found); `frontend/tests/e2e/public-rate-limit.spec.ts` (the respondent's address forwarded, a busy link, a 429 answer)
- Live stack: `frontend/scripts/stack-loop-check.mjs` builds a survey in three languages, opens it, answers it in Urdu at 360 px, reads the results, closes it and checks the stored columns.

## Known limits and next steps
- No email or WhatsApp distribution yet: staff share the link themselves.
- Open-text answers are listed, not grouped into themes. AI theme extraction (citing the answers it drew from) is not built.
- One answer per question. No multiple choice, matrix questions or branching.
- Nothing stops one person from answering twice, apart from the rate limit.
