# Academics

| | |
|---|---|
| Requirement IDs | ACD-1 (curriculum, question bank, faculty profiles, early warnings; linked to outcomes) |
| Phase | Frontend: 1 (sample screen), rebuilt in 10 · Backend: 10 |
| Status | Frontend: built · Backend: built. Attendance and Moodle activity in early warnings since phase 11, slice 10 ([moodle-integration.md](moodle-integration.md)). |
| Owner roles | Edit right writes; Review right reviews questions and sees early warnings; Approve right approves curriculum steps and questions; every user keeps their own faculty profile; administrators set workload limits |

## Purpose
A QA office needs the academic records behind its outcomes: which curriculum version is in force and who approved it, exam questions mapped to course learning outcomes with a sensible Bloom spread, marking rubrics tied to those outcomes, faculty qualifications and workload, and students who may need help. Academics keeps them per programme, built on the programmes, courses and CLOs from [outcomes.md](outcomes.md).

## User flows
The screen has a programme selector and five tabs.

1. **Curriculum**
   1. **New version** (Edit right): version name (unique in the programme), date in force, what changes, and 1 to 6 approval steps. The form suggests "Department board, Faculty board, Academic council"; the university changes them as it needs.
   2. A draft can be edited or deleted. **Submit for approval** sends it to the steps.
   3. The Approve right (QA Director, Dean) completes the steps **in order**; each records who and when. The last step approves the version.
   4. **Return for changes** (Approve right) sends a submitted version back to draft with a note and clears the steps.
   5. An approved version is final; changes go in a new version. The approved version with the latest date not after today is marked **In force**.
2. **Question bank** (not shown to External Reviewers: exam security)
   1. **Add question** (Edit right): course, CLO of that course, text, Bloom level, marks (1-100). It starts as a draft.
   2. **Mark reviewed**: someone with the Review right who is not the author. **Approve**: the Approve right, once reviewed.
   3. The author, or anyone with the Review right, can edit; any edit returns the question to draft so it is reviewed again. The author deletes their own draft; the Approve right deletes any question.
   4. A Bloom bar chart and the share of analyze, evaluate and create questions are shown for the selection, with a note when it is under 30%.
3. **Rubrics** (Edit right writes): course, title and 1 to 12 criteria with whole-number weights that add up to 100; each criterion may point at a CLO of the course.
4. **Faculty**
   1. **Fill in my profile** (everyone except External Reviewers): rank, qualification, specialisation, teaching hours per week (0-80, one decimal), advisees, research outputs (title, year, type; up to 50).
   2. The list shows everyone who has filled in a profile (suspended accounts are hidden). **Courses** are the course offerings linked to the person's account as instructor (phase 11, **Outcomes → Instructors**).
   3. Workload is teaching hours against the person's limit (12 h by default): within, near (90% or more) or over. Administrators (**Set limit**) change the limit.
5. **Early warnings** (Review right: QA Director, Dean, Programme Coordinator)
   1. Computed from imported marks each time; nothing is stored. Flags:
      - **Below the pass mark in a course**: the student's average of all their marks in the course is under the programme's pass threshold.
      - **Missed an assessment**: the course has an assessment the student has no mark for.
      - **Average fell 10 points or more since last term**: average over the student's courses in their latest term against the term before (as in the outcomes trend: dated terms by start date, then undated ones in course import order; QA bug #5).
   2. Level: one flag low, two medium, three high. Highest first.
   3. Students appear only as **S-** and 8 characters of the pseudonymous reference made at marks import. **Check a student**: an adviser types a student ID; it is turned into the same reference, the student's row is shown, and the ID is not stored, logged or kept on screen.
   4. Attendance (CSV) and Moodle activity add the flags "Attendance below 75% in a course" (the exact share: 500 of 667 sessions is 74.96% and is flagged, though shown as 75.0; QA bug #11) and "No Moodle activity for more than 14 days" ([moodle-integration.md](moodle-integration.md)).

## Frontend
- Route: `app/(app)/academics/page.tsx`, inside `PlanGate feature="outcomes"`
- Components (`features/academics/components/`): `academics-view.tsx`, `curriculum-panel.tsx`, `question-bank.tsx`, `rubrics-panel.tsx`, `faculty-panel.tsx`, `early-warnings-panel.tsx`
- Data: `features/academics/use-academics.ts` (programmes, the selected programme's detail from `/v1/programs/{id}` for courses and CLOs, its curriculum, questions, rubrics and warnings, and the faculty list and own profile). It does not request the question bank for External Reviewers or warnings without the Review right.
- Helpers: `features/academics/utils.ts` (Bloom counts, higher-order share, weight totals, workload state, hour validation)
- States: signed out, no programmes, loading, error with retry, read-only notice; empty states per tab
- Changed elsewhere (2026-12-13): when a curriculum version was submitted, approved or returned in another tab or by another person, `409 curriculum_not_draft` / `curriculum_not_submitted` on edit, delete, submit, approve or return shows "Someone else changed version … a moment ago" and reloads the list, so stale buttons disappear (open dialogs close)
- Phase 11 QA (2027-01-01): approving a curriculum step answers `409 own_curriculum` (you prepared this version: another approver must approve it) or `409 already_decided` (the step was decided first: treated as changed elsewhere, so the list reloads). In the question bank, `409 question_not_draft` on "Mark reviewed" (and `question_not_reviewed` on approve) says "Someone else changed this question a moment ago" and reloads the list instead of the generic toast. Mapping: `features/academics/errors.ts`
- i18n: `lib/i18n/{en,ar}/academics.ts`

## Backend
- Endpoints (`api/app/routers/academics.py`, all behind the `outcomes` plan feature; details in `docs/API_CONTRACT.md`):
  - curriculum: `GET`/`POST /v1/programs/{id}/curriculum`, `PUT`/`DELETE /v1/curriculum/{id}`, `POST /v1/curriculum/{id}/submit`, `/approve-step`, `/return`
  - questions: `GET /v1/programs/{id}/questions`, `POST /v1/courses/{id}/questions`, `PUT`/`DELETE /v1/questions/{id}`, `POST /v1/questions/{id}/review`, `/approve`
  - rubrics: `GET /v1/programs/{id}/rubrics`, `POST /v1/courses/{id}/rubrics`, `PUT`/`DELETE /v1/rubrics/{id}`
  - faculty: `GET /v1/faculty`, `GET`/`PUT /v1/faculty/me`, `PUT /v1/faculty/{userId}/workload-limit`
  - early warnings: `GET /v1/programs/{id}/early-warnings`, `POST /v1/programs/{id}/early-warnings/lookup`
- Rules: `api/app/services/academics.py`
- Tables (migration 0012): `curriculum_versions`, `curriculum_steps`, `bank_questions`, `rubrics`, `faculty_profiles`; tenant tables with row-level security, children joined by (`university_id`, `id`). A question's CLO must belong to its course (composite foreign keys to `courses` and `clos`).
- Demo seed: `api/app/seed/sample-academics.json` (two curriculum versions, four questions and a rubric for the BSCS sample, marked "Synthetic sample"); added once by `seed-demo`.
- Audit entries: `curriculumCreated`, `curriculumUpdated`, `curriculumDeleted`, `curriculumSubmitted`, `curriculumStepApproved`, `curriculumApproved`, `curriculumReturned`, `questionAdded`, `questionUpdated`, `questionReviewed`, `questionApproved`, `questionDeleted`, `rubricSaved`, `rubricDeleted`, `facultyProfileUpdated`, `workloadLimitChanged`. Question entries carry the course and CLO codes, never the question text; a return note stays on the version, not in the log.

## Data and privacy
- Students: only the pseudonymous reference from marks import (keyed HMAC of the student ID); no name or ID is stored by academics. A lookup ID exists only for the request.
- Faculty profiles are personal data about staff, visible to everyone in the university, written by the person. "Delete my data" deletes the profile with the account (`ON DELETE CASCADE`) and replaces the person's name in curriculum steps, versions, questions and rubrics with "Deleted user" (`services/privacy.py`).
- Question text is exam content: kept out of logs and the audit log, and hidden from External Reviewers.

## Tests
- Backend: `api/tests/test_academics.py`: curriculum steps in order, return clears them, approved is final and in force, duplicate names refused; question CLO must be the course's, the author cannot review, approval needs review, edits return to draft, External Reviewers get 403, no question text in the audit log; rubric weights and CLOs; profiles per account, courses by linked instructor account, workload limit by administrators, isolation, deletion with the account; early warnings matching the hand-checked sample (6 students, 5 flagged), lookup by ID in any case, Review right needed; Basic plan gets 402. Route security covers the new routes automatically.
- Unit: `frontend/tests/unit/academics.spec.ts`, `frontend/tests/unit/server-errors.spec.ts` (own_curriculum, already_decided, question_not_draft)
- End to end: `/academics` in the route, accessibility and mobile runs (signed-out state)
- Stack: `frontend/scripts/stack-academics-check.mjs`: faculty draft, submit, add a question and a profile; the QA Director drafts and submits the version but is refused approving it (409 `own_curriculum`), three other QA Directors (`stack.approver1..3@example.edu`) approve one step each, the first is refused a second step (409 `already_decided`), the steps name their approvers; the QA Director reviews and approves the question, writes a rubric (refused at 90%), sees 5 of 6 students flagged by code, finds S03 by ID and raises a workload limit; faculty cannot see warnings; the audit log has all ten actions without question text. A stale second tab that submits the same version again gets the "changed elsewhere" message and then shows the submitted version.

## Role scoping (phase 11)
Curriculum versions, the question bank, rubrics and early warnings follow the programme or course: a Dean works on their college's programmes, a Programme Coordinator on their programmes, Faculty on the courses they teach (questions and rubrics), with programme lists read-only for the programmes they teach in. Out of scope is `404 not_found`. See the who-sees-what table in [auth-and-roles.md](auth-and-roles.md).

## Known limits and next steps
- Attendance and LMS-inactivity flags come with the LMS.
- Fixed in phase 11: courses on a profile come from the linked instructor account, not from matching the typed name. Migration 0016 linked existing courses where the imported name matched exactly one account; the rest are linked on **Outcomes → Instructors**.
- No curriculum document upload or comparison between versions; the "changes" text describes them. Course lists per version are not tracked.
- Questions cannot yet be assembled into an exam paper; rubric scores are not recorded per student.
- Workload uses self-reported teaching hours, not timetables.

## QA and security review fixes (phase 11, migration 0023)
- Curriculum changes (update, delete, submit, approve a step, return) hold the version's row (`SELECT … FOR UPDATE`), so two people acting at once are taken one after the other.
- Separation of duties: the version's author cannot approve its steps (`409 own_curriculum`), and one person decides one step of a version (`409 already_decided`). A three-step chain therefore needs three approvers (QA Director or Dean).
- Tests: `api/tests/test_academics.py` (three approvers, already_decided), `api/tests/test_review_fixes.py` (own version, two approvals of the last step at once).
