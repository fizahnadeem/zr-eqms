# Governance and transparency

| | |
|---|---|
| Requirement IDs | GOV-1 |
| Phase | Frontend: 1 (sample screen) · Backend: 10 |
| Status | Frontend: committees, minutes with actions, policy register with review states, decision log, and the public `/transparency` page; with no data source yet the screen shows the shared empty state (no sample records ship) · Backend: not built |

## Files
`features/governance/*`, `features/transparency/*`, `app/transparency/page.tsx`. Policy review states are computed from the demo date (`lib/clock.ts`).

## Tests
Route, accessibility and mobile coverage in `frontend/tests/e2e`.
