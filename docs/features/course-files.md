# Course files

| | |
|---|---|
| Requirement IDs | CRS-1 |
| Phase | Frontend: 1, 7 · Backend: 7 |
| Status | Built (phase 7). Signed in, it reads and writes the database. Signed out (demo mode) it shows an empty state. |
| Owner roles | Read: everyone in the university. Tick checklist items and save the report: Edit right. Approve: Approve right (QA Director, Dean). |

## Purpose
Each course offering has one course file. A course file is a completeness checklist, the course's outcome attainment (from [outcomes.md](outcomes.md)) and a course report. An approver signs the report off, and the file can then be printed or saved as a PDF.

## User flows
1. **List:** every course file with its checklist progress, the required items still open and its report status (`empty`, `drafted`, `approved`). The open file is kept in the URL as `?id=`.
2. **Checklist:** 10 items, each ticked or unticked with who and when. Eight are required: course outline, weekly plan, attendance record, assessment instruments, answer keys, student work samples, result sheet and CLO attainment. Two are optional: student feedback and improvement plan. A tick shows at once and is saved and audited (`courseFileUpdated`). Since phase 11 each item can name the evidence record that shows it (**Link evidence**, a code such as EV-001; an unknown code is refused with `evidence_not_found`). The code opens the record in the Evidence Library.
3. **Outcomes:** the course's CLO attainment and course PLO figures, calculated as in [outcomes.md](outcomes.md).
4. **Report:**
   1. **Draft** builds a narrative from the course's figures, in English or Arabic. It uses no AI and gives the same text every time. Nothing is stored until saved.
   2. The editor revises the text and saves it. The status becomes `drafted`, audited as `courseReportSaved`.
5. **Approve:** needs the Approve right, every required item done and a saved report. Approval is audited (`courseReportApproved`). It locks the checklist, the report and the course's marks import (`409 course_file_locked`).
6. **Reopen** (phase 11): an approver can reopen an approved file with a note of at least 3 characters. The checklist, the report and the marks can change again; the report goes back to drafted and needs a new approval. The note, who and when are shown on the file. Audited as `courseFileReopened` with the note's length only. CLO statements and targets are locked while the file is approved ([outcomes.md](outcomes.md)).
7. **Export:** "Print or save as PDF" opens `/course-files/[id]/print`. The page holds the checklist, outcomes, report and approval, with the app's navigation hidden for print.

## Frontend
- Routes: `app/(app)/course-files/page.tsx` and `app/(app)/course-files/[id]/print/page.tsx`
- Components (`features/course-files/components/`):
  - `course-files-view`, `course-list`, `course-detail`, `course-checklist`
  - `course-outcomes-table`, `course-report`, `course-file-print`
  - phase 11: `checklist-evidence` (evidence code per item), `reopen-file-dialog`
- Data: `features/course-files/use-course-files.ts` (`useCourseFiles`, `useCourseFile`)
- Logic: `features/course-files/utils.ts` (`checklistPercent`)

## Backend
- Routes: `api/app/routers/course_files.py`:
  - `GET /v1/course-files` and `GET /v1/course-files/{id}`
  - `PATCH …/items/{key}`
  - `PUT …/report`, `POST …/report/draft` and `POST …/report/approve`
  - `POST …/reopen` (phase 11, Approve right and the course in scope)
  - Full details in `docs/API_CONTRACT.md`.
- Service: `api/app/services/course_files.py`. `CHECKLIST` defines the items. `draft()` builds the report text from fixed sentences per locale.
- Tables (migration 0007): `course_files` (one per course offering, created when the programme is imported) and `course_file_items`. Migration 0018 adds `course_file_items.evidence_code` and `course_files.reopened_by_label`, `reopened_at`, `reopen_note`.
- Delete my data: the person's name in checklist ticks and approvals is replaced by "Deleted user".

## Tests
- API and database: `api/tests/test_outcomes.py`. It covers the course-file lifecycle: a draft in both languages, the refusals (required items left, no saved report, no Approve right), approval, locking, and refused marks after approval.
- API: `api/tests/test_workflows.py` (phase 11): evidence links (unknown and malformed codes refused), reopen refused before approval and for non-approvers, the CLO lock before and after reopening, the audit entry without the note.
- Frontend unit: `frontend/tests/unit/outcomes.spec.ts` (`checklistPercent`); `workflows.spec.ts` (strings).
- End to end: `frontend/tests/e2e/outcomes.spec.ts` covers the signed-out state.
- Live stack: `frontend/scripts/stack-outcomes-check.mjs` checks draft, save, the checklist, approval, the lock, the print page, the 409 for marks after approval, the CLO edit refused while approved, reopening with a note, an evidence link (an unknown code refused), and that Faculty can tick items but not approve.

## Role scoping (phase 11)
The course file list shows only courses in the caller's scope (Faculty: the courses they teach). Opening, ticking, saving, drafting and approving a file outside the scope is `404 not_found`. See [auth-and-roles.md](auth-and-roles.md).

## Known limits and next steps
- Checklist items are ticked by hand; a linked evidence code does not tick the item by itself.
- Export is the browser's print-to-PDF. No PDF is generated on the server.
- Only the last reopening is shown on the file; earlier ones are in the audit log.
- The draft uses fixed sentences, not AI. An AI-written draft that cites marks and outcomes could be added through the worker later.

## QA and security review fixes (phase 11, migration 0023)
- `course_files.reopened_by` records who reopened the file; Delete my data replaces `reopened_by_label`, and the instructor name copied onto courses they teach (`courses.instructor`). Approval takes the course's marks lock (see moodle-integration.md). Tests: `api/tests/test_review_fixes.py`.
