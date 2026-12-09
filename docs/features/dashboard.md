# Dashboard

| | |
|---|---|
| Requirement IDs | KPI-1 (role dashboard), design 5.6 |
| Phase | Frontend: 0–1, 8, 11 · Backend: 8 (KPIs, findings and actions), 11 (aggregates) |
| Status | Signed in: every card is live. Signed out: the shared empty state. AI insights: **Planned** (card removed) |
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

**AI insights: Planned.** The demo-era card is removed. AI suggestions that cite records already appear where the decision is made (criterion review, self-study, course reports); a dashboard digest of them is not built.

## Frontend
- Route: `app/(app)/dashboard/page.tsx`
- Components: `features/dashboard/components/{quality-cards,live-cards,readiness-card,deadlines-card,trend-card,program-comparison-card}.tsx`, chart `components/charts/bar-chart.tsx`
- Data: `features/dashboard/use-dashboard.ts` (`GET /v1/dashboard`), `quality-cards.tsx` (`/v1/kpis?mine=true`, `/v1/findings`, `/v1/actions`)
- States: loading, error with retry, empty deadlines; a card with no data is left out. i18n: `lib/i18n/{en,ar}/dashboard.ts`

## Backend
- `GET /v1/dashboard` (`api/app/routers/dashboard.py`, `api/app/services/dashboard.py`): computed per request from frameworks and human reviews, outcomes (the same attainment rules R1 to R9 as the outcomes screens), evidence, audits, actions and surveys. Nothing stored, nothing audited (read-only).
- Tenant isolation: one `tenant_session` (row-level security); scope from `services/scope.py`.

## Tests
- Backend: `api/tests/test_reporting.py` (readiness after a review, trend and comparison from marks, deadlines, scope, plan, isolation)
- End to end: `frontend/tests/e2e/dashboard.spec.ts` (signed out); unit: `frontend/tests/unit/reporting.spec.ts`
- Live stack: `frontend/scripts/stack-reporting-check.mjs` (cards live), `stack-loop-check.mjs` (My KPIs), `stack-crawl-check.mjs` (every role)

## Known limits and next steps
- Terms are listed in the order the programmes list them until term dates exist (phase 11, slice 5).
- Readiness counts every active framework; there is no per-campus or per-cycle filter.
