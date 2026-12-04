# Audits, actions and risks

| | |
|---|---|
| Requirement IDs | AUD-1, RSK-1 |
| Phase | Frontend: 1 (sample screen) · Backend: 8 |
| Status | Frontend: calendar, checklists, findings with AI root-cause suggestions, kanban and risk heatmap; with no data source yet the screen shows the shared empty state (no sample records ship) · Backend: not built |

## User flows
- Audit calendar and checklists
- Findings with a closing-the-loop timeline. The AI root cause is a suggestion that a person confirms.
- Action board
- Risk register: likelihood × impact heatmap, with owners

## Files
`features/audits/*`, `lib/services/audits.ts`

## Backend (not built)
Audit, Finding, Action and Risk tables with audited state changes.

## Tests
Route, accessibility and mobile coverage in `frontend/tests/e2e`.
