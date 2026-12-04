# Dashboard

| | |
|---|---|
| Requirement IDs | KPI-1 (role dashboard), design 5.6 |
| Phase | Frontend: 0–1 · Backend: 2 onwards (aggregates) |
| Status | Frontend: built; with no data source yet the screen shows the shared empty state (no sample records ship) · Backend: not built |
| Owner roles | All staff roles. Accepting AI insights: reviewer roles. Marking actions done: editor roles. |

## Purpose
Answers "how ready are we, and what needs me today?" for the selected university, campus and cycle.

## User flows
1. **Readiness**: weighted score for the selected framework, with a breakdown by standard. It reflects accepted human reviews.
2. **Needs your attention**:
   - evidence gaps, linking to their criterion review
   - expiring and expired documents, linking to the evidence record
   - overdue actions, each with "Mark done" (audited)
3. **PLO attainment trend**: bars against the 70% target line, plus a screen-reader table.
4. **Program comparison**: horizontal bars, each with a target tick.
5. **Upcoming deadlines and visits.**
6. **AI insights**: each cites its source record and is labelled "AI suggestion" until accepted or dismissed (audited).

## Frontend
- Route: `app/(app)/dashboard/page.tsx`
- Components: `features/dashboard/components/*`, shared chart `components/charts/bar-chart.tsx`
- Data: `lib/services/dashboard.ts` (empty until outcomes, audits and actions have backends). Each card renders only when it has data; with none, the page shows the empty state.
- State: `lib/store/actions/dashboard.ts`. The topbar context comes from the store (`org`).

## Backend (not built)
`GET /api/dashboard?cycle=` returning readiness per framework, attention items, trend, program scores, deadlines and open insights, all scoped to the caller's role and `university_id`.

## Tests
End to end: `frontend/tests/e2e/dashboard.spec.ts`

## Known limits and next steps
Data is static. Role-specific dashboards (Dean sees own college) come with tenancy in phase 3.
