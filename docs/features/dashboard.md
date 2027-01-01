# Dashboard

| | |
|---|---|
| Requirement IDs | KPI-1 (role dashboard), design 5.6 |
| Phase | Frontend: 0–1, 8, 11 · Backend: 8 (KPIs, findings and actions), 11 (aggregates) |
| Status | Signed in: every card is live, including Insights and the AI digest (phase 11, 2026-12-12). Signed out: the shared empty state |
| Owner roles | All staff roles. Programme-level figures follow role scoping |

## Purpose
Answers "how ready are we, and what needs me today?" for the person's university.

## User flows
Signed in, the dashboard shows:
1. **My KPIs** (phase 8): the KPIs owned by the user's role, each with latest value, target and status in words. QA Director and University Admin see all KPIs.
2. **Open findings and actions** (phase 8): the count of open findings and overdue actions, up to six open findings and five overdue actions, each linking to the finding.
3. **Accreditation readiness** (phase 11): a weighted score per framework (met 1, partly met 0.5, missing and unclear 0, as on the accreditation screen), criteria met, a breakdown by standard, and a link when AI results wait for a person.
4. **Upcoming deadlines and visits** (phase 11): the next 90 days, 12 at most: audits and external visits, corrective actions due, evidence expiring, surveys closing. Each links to its screen.
5. **PLO attainment trend** (phase 11): by term, the mean of the programmes' PLO attainment, against the 70% line, with a screen-reader table.
6. **Programme comparison** (phase 11): mean PLO attainment per programme from all imported marks. Programmes without marks are named below the chart, not drawn as 0%.

Cards outside the plan are left out (trend and comparison need `outcomes`; audits, actions and surveys in deadlines need `quality`). A Programme Coordinator, Dean or Faculty member sees programme figures only for the programmes in their scope.

7. **Insights** (phase 11, 2026-12-12): signals worked out from live records, most urgent first, each with a count, the codes of up to five records it came from and a link: corrective actions past due, open critical risks (score 15 or more), expired evidence, evidence expiring within 30 days, criteria missing or unclear, AI results waiting for review, PLOs below target, KPIs missing target, policies past review, days to the next external visit. Signals follow the plan (PLOs need `outcomes`; actions, risks, KPIs and visits need `quality`; policies need the governance feature) and the caller's scope for PLOs.
8. **AI digest** (plan feature `ai`, Edit right like the assistant, because it spends model tokens; the button is not shown to the External Reviewer or the University Admin): "Write an AI digest" asks the worker (kind `digest`) for a short summary in the screen's language written only from the signals. Like a course-report narrative, a digest that uses any number not in the signals is withheld ("rejected"). It is marked as an AI suggestion, shown once and never stored; rate-limited with the assistant (30 an hour per person).

## Frontend
- Route: `app/(app)/dashboard/page.tsx`
- Components: `features/dashboard/components/{quality-cards,live-cards,insights-card,readiness-card,deadlines-card,trend-card,program-comparison-card}.tsx`, chart `components/charts/bar-chart.tsx`
- Data: `features/dashboard/use-dashboard.ts` (`GET /v1/dashboard`), `quality-cards.tsx` (`/v1/kpis?mine=true`, `/v1/findings`, `/v1/actions`)
- States: loading, error with retry, empty deadlines; a card with no data is left out. i18n: `lib/i18n/{en,ar}/dashboard.ts`
- AI digest refusals (phase 11 QA, 2027-01-01, `features/dashboard/digest-error.ts`): `429` says digests were asked for many times this hour and, with `Retry-After`, "Try again in N minutes" (rounded up); `422 request_too_large` says there are too many signals for one digest (the assistant reads 4,000 characters at most); anything else keeps "could not be written right now".

## Backend
- `GET /v1/dashboard` (`api/app/routers/dashboard.py`, `api/app/services/dashboard.py`): computed per request from frameworks and human reviews, outcomes (the same attainment rules R1 to R9 as the outcomes screens), evidence, audits, actions and surveys. Nothing stored, nothing audited (read-only).
- `GET /v1/dashboard/insights` (`api/app/services/insights.py`): the signals, computed per request, nothing stored.
- `POST /v1/dashboard/insights/digest` (feature `ai`, CSRF, rate-limited): the AI digest over Postgres NOTIFY (`services/assistant.py`, `worker/worker/assistant.py` kind `digest`, `worker/worker/llm/assist.py` `draft_digest`). Only token counts are recorded (`llm_usage`, task `draft`). Not audited: nothing is stored or changed.
- Tenant isolation: one `tenant_session` (row-level security); scope from `services/scope.py`.

## Tests
- Backend: `api/tests/test_reporting.py` (readiness after a review, trend and comparison from marks, deadlines, scope, plan, isolation), `api/tests/test_insights.py` (signals name their records, plan, isolation; digest kind, CSRF, Edit right, rejected, rate limit, plan); worker `tests/test_assistant.py` (digest number check, demo provider)
- End to end: `frontend/tests/e2e/dashboard.spec.ts` (signed out); unit: `frontend/tests/unit/reporting.spec.ts`, `frontend/tests/unit/server-errors.spec.ts` (digest refusals)
- Live stack: `frontend/scripts/stack-reporting-check.mjs` (cards live, insights, AI digest), `stack-loop-check.mjs` (My KPIs), `stack-crawl-check.mjs` (every role)

## Known limits and next steps
- Terms are listed in the order the programmes list them until term dates exist (phase 11, slice 5).
- Readiness counts every active framework; there is no per-campus or per-cycle filter.

## QA and security review fixes (phase 11, migration 0023)
- The digest's number check compares against the signals' counts only: numbers inside the signal labels ("score 15 or more", "within 30 days") are refused, record codes must be ones listed, and Eastern Arabic digits are compared as 0-9 (also in course-report narratives). Tests: `worker/tests/test_assistant.py`.
