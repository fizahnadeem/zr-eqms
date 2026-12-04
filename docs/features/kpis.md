# KPIs

| | |
|---|---|
| Requirement IDs | KPI-1 |
| Phase | Frontend: 1 (sample screen) · Backend: 8 |
| Status | Frontend: library, trends, benchmarks and "ask" tab; with no data source yet the screen shows the shared empty state (no sample records ship) · Backend: not built |

## User flows
- KPI library: owner, frequency, direction, target, benchmark
- Trends against target
- Benchmarks
- Canned question-and-answer charts

## Files
`features/kpis/*`, `lib/services/kpis.ts`

## Backend (not built)
Kpi and KpiValue tables, `GET /api/kpis`, `POST /api/kpis/{id}/values`, and role-scoped dashboards.

## Tests
Route, accessibility and mobile coverage in `frontend/tests/e2e`.
