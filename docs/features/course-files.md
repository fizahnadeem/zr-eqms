# Course files

| | |
|---|---|
| Requirement IDs | CRS-1 |
| Phase | Frontend: 1 · Backend: 7 |
| Status | Frontend: built; with no data source yet the screen shows the shared empty state (no sample records ship) · Backend: not built |
| Owner roles | Edit: editor roles. Approve report: QA Director, Dean. |

## Purpose
Tracks each course file's completeness, its outcome attainment, and the course report.

## User flows
1. Course list with checklist progress and report status.
2. Course detail: tick checklist items. Required items gate approval.
3. "Draft report with AI" fills the narrative inside an "AI suggestion" frame. The editor revises and saves.
4. An approver approves once every required item is done. Approval is audited and locks the file.

## Frontend
- Route: `app/(app)/course-files/page.tsx`
- Components: course-files-view, course-list, course-detail, course-checklist, course-outcomes-table, course-report
- State: `lib/store/actions/course-files.ts`

## Backend (not built)
`GET /api/course-files`, `PATCH /api/course-files/{id}/checklist`, `POST /api/course-files/{id}/report/draft` (AI, citing marks and outcomes), `POST /api/course-files/{id}/report/approve`, `GET /api/course-files/{id}/export` (PDF).

## Tests
End to end: `frontend/tests/e2e/outcomes.spec.ts` (course file flow)

## Known limits and next steps
Export to PDF and links to uploaded evidence are pending.
