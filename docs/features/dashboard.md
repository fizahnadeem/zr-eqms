# Dashboard

| | |
|---|---|
| Requirement IDs | KPI-1 (role dashboard), design 5.6 |
| Phase | Frontend: 0–1, 8 · Backend: 8 (KPIs, findings and actions) |
| Status | Signed in: **My KPIs** and **Open findings and actions** cards from the API (phase 8). The other cards still have no data source and stay hidden. Signed out with no data: the shared empty state. |
| Owner roles | All staff roles. Accepting AI insights: reviewer roles. Marking actions done: editor roles. |

## Purpose
Answers "how ready are we, and what needs me today?" for the selected university, campus and cycle.

## User flows
0. **Signed in** (phase 8, KPI-1 "a dashboard per role"):
   - **My KPIs**: the KPIs owned by the user's role, each with latest value, target and status in words. QA Director and University Admin see all KPIs.
   - **Open findings and actions**: the count of open findings and overdue actions, up to six open findings and five overdue actions, each linking to the finding.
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
- Live cards: `features/dashboard/components/quality-cards.tsx` (`GET /v1/kpis?mine=true`, `/v1/findings`, `/v1/actions`); with no session it renders the page's fallback.
- Data for the other cards: `lib/services/dashboard.ts` (still empty). Each renders only when it has data.
- State: `lib/store/actions/dashboard.ts`. The topbar context comes from the store (`org`).

## Backend
No dashboard endpoint of its own: the live cards use the KPI and findings routes ([kpis.md](kpis.md), [audits.md](audits.md)). Readiness, trend, programme comparison, deadlines and insights cards still need their aggregates.

## Tests
- End to end: `frontend/tests/e2e/dashboard.spec.ts` (signed out)
- Live stack: `frontend/scripts/stack-loop-check.mjs` checks that My KPIs lists a new KPI; `stack-crawl-check.mjs` opens the dashboard as each role

## Known limits and next steps
- Roles see KPIs by owner role, not by college or programme.
- Readiness, attainment trend, comparison, deadlines and insights are not yet fed from the live modules.
