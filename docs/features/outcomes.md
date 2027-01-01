# Outcomes (OBE)

| | |
|---|---|
| Requirement IDs | OBE-1, OBE-2 |
| Phase | Frontend: 0–1, 7 · Backend: 7 |
| Status | Built (phase 7). Signed in, the screen reads and writes the database through the API. Signed out (demo mode) it shows an empty state; no sample records ship in the app. The sample programme is seeded on the server for the demo university. |
| Owner roles | Read: everyone in the university. Change the mapping and import marks: Edit right (QA Director, Dean, Programme Coordinator, Faculty). Import a programme: Administer right (QA Director, University Admin). |

## Purpose
Keeps a programme's PEO, PLO and CLO statements and the CLO-to-PLO mapping with weights. It also calculates CLO and PLO attainment from imported marks, by a fixed, hand-checkable method.

## User flows
1. Choose a programme. Tabs: **PEOs**, **PLOs** (target, Bloom level, programme attainment with attained or not), **CLOs** (per course offering, with students and attainment), **Mapping**, **Attainment**, **Marks import**.
2. **Mapping matrix** (OBE-1): set each CLO's contribution to each PLO: none, low (1), medium (2) or high (3). Each change is saved at once, confirmed by a toast, and audited as `mappingChanged` with the old and new level. PLO figures recalculate.
3. **Attainment**: a course-by-PLO table against each PLO's target, programme PLO figures, and a term trend.
4. **Marks import** (OBE-2), one course offering at a time:
   1. Choose the course, then choose a CSV file (2 MB at most) or paste one.
   2. The screen shows a local preview of CLO attainment, rounded to whole numbers. The server's figure is the official one.
   3. Import. The import is all or nothing: if any row is wrong, nothing is stored and every refused row is listed with its line number and reason.
   4. A new import replaces that course's marks. Import history (rows, students, who, when) is kept.
   5. Imports are refused once the course file is approved (`course_file_locked`).
5. **Edit statements and targets** (phase 11): an **Edit** button on each PEO, PLO and CLO row changes the statement, and for PLOs and CLOs the target (1 to 100%). PEOs and PLOs need the Edit right and the programme in scope; CLOs the course in scope, and are refused while the course file is approved (reopen it first). Codes, Bloom levels and the mapping are not changed here, and the attainment rules R1 to R9 are unchanged: a new target changes only whether a figure counts as attained. Audited as `outcomeEdited` with the changed fields and, for a target, `from` and `to`.
6. **Terms** (phase 11): the tab lists the terms named by courses, with their dates. Administrators set a start date and optionally an end date (`PUT /v1/terms/{name}`), add a dated term before its courses exist, or remove the dates. The trend on this screen and on the dashboard orders terms by start date; undated terms come after, by name. Audited as `termSaved` and `termDeleted`.

## Import formats

**Programme** (`POST /v1/programs` or `python -m app.cli import-program FILE.json`), sample `samples/outcomes/program.json`:
```json
{ "code": "BSCS", "name": "…", "passThreshold": 50,
  "peos": [{ "code": "PEO1", "statement": "…" }],
  "plos": [{ "code": "PLO1", "statement": "…", "bloom": "apply", "target": 70, "peos": ["PEO1"] }],
  "courses": [{ "code": "CS101", "title": "…", "term": "2025-26 Fall", "instructor": "…",
                "clos": [{ "code": "CLO1", "statement": "…", "target": 70, "plos": { "PLO1": 3 } }] }] }
```
Codes are unique within their list, and (course code, term) is unique. A PLO may name only PEOs in the file, and a CLO may map only to PLOs in the file. Each course row is one offering, so the same course in another term is another row. Terms appear in the trend in file order.

**Marks CSV**, samples `samples/outcomes/marks-cs101.csv` and `marks-cs201.csv`:
```
student_id,course_code,assessment,clo_code,mark_percent
S01,CS101,Quiz 1,CLO1,70
```
- `mark_percent` is 0 to 100, with at most 2 decimals.
- Every row's `course_code` must be the chosen course.
- Each (student, assessment, CLO) may appear only once.
- At most 20,000 rows and 2 MB.
- A refused row is reported as `row:<line>:<reason>`. The reasons are `columns`, `student_id`, `course_mismatch`, `assessment`, `clo_unknown`, `mark_invalid` and `duplicate`.

**Student IDs are never stored.** Each is replaced by `student_ref`: the first 32 hex characters of HMAC-SHA256 over `<university id>:<student id>`. The key is derived from the server secret, so the same student keeps the same reference across imports.

## Attainment method
The rules are R1–R9 in `docs/evaluation/attainment-worked-example.md`, which also works through the sample by hand.
1. **R1.** A student's CLO score is the mean of that student's marks on the CLO. A missing mark is left out, not counted as 0.
2. **R2.** The student achieves the CLO when the score is at least the programme's pass threshold (default 50).
3. **R3.** CLO attainment = achievers ÷ students with marks on that CLO.
4. **R4.** The CLO is attained when its attainment is at least the CLO's target (default 70).
5. **R5.** Course PLO attainment = the mean of the course's mapped CLO attainments, weighted by mapping level (1–3). CLOs with no marks are left out.
6. **R6.** Programme PLO attainment pools every mapped CLO across courses the same way. It is not an average of course figures.
7. **R7.** The PLO is attained when its attainment is at least the PLO's target.
8. **R8.** The trend for each term is the mean of that term's course PLO figures.
9. **R9.** All arithmetic is exact (fractions). Rounding (half up, one decimal) happens only for display, and targets compare the exact value.

Step 1 runs in SQL as an exact sum and count per student and CLO. The rest is `api/app/services/attainment.py`, which has no database code.

## Frontend
- Route: `app/(app)/outcomes/page.tsx` → `features/outcomes/components/outcomes-view.tsx`
- Components:
  - `outcome-tables.tsx`: PEO, PLO and CLO tables
  - `mapping-matrix.tsx`
  - `attainment-view.tsx`
  - `marks-import.tsx`
  - `attainment-badge.tsx`: the status is given in words as well as colour
  - phase 11: `outcome-edit-dialog.tsx`, `terms-panel.tsx` (`useTerms` in `use-outcomes.ts`)
- Data: `features/outcomes/use-outcomes.ts`, which uses `/api/v1/programs…`
- Logic: `features/outcomes/utils.ts`:
  - `parseMarksCsv` and `computeCloAttainment` for the local preview
  - `parseRowErrors` reads the server's refused rows
- Phase 11 QA (2027-01-01): a mapping change on a course whose course file is approved is refused with `409 course_file_locked`; the matrix says "The CS101 course file is approved, and this mapping is part of its figures… Reopen the course file first" instead of the generic failure (`outcomes.mapping.locked`). The Moodle tab hides the course-link form from Faculty (`docs/features/moodle-integration.md`).

## Backend
- Routes:
  - `api/app/routers/outcomes.py`: `GET/POST /v1/programs`, `GET /v1/programs/{id}`, `PUT /v1/clos/{clo}/plos/{plo}`, `POST /v1/courses/{id}/marks`; phase 11: `PATCH /v1/peos/{id}`, `/v1/plos/{id}`, `/v1/clos/{id}`, `GET /v1/terms`, `PUT/DELETE /v1/terms/{name}`. Full details in `docs/API_CONTRACT.md`.
- Services:
  - `services/outcomes.py`: import, read, mapping
  - `services/marks.py`: CSV parsing, pseudonymising, all-or-nothing replace
  - `services/attainment.py`: the pure calculation
- Tables (migration 0007): `programs`, `peos`, `plos`, `courses`, `clos`, `clo_plo_links`, `mark_imports`, `marks`. Each has row-level security, and its foreign keys include the university.
- Table (migration 0018): `academic_terms` (name, start, optional end; unique name per university).
- Audit actions: `programImported`, `mappingChanged`, `marksImported`, and since phase 11 `outcomeEdited`, `termSaved`, `termDeleted`. Each records counts and codes only, never student IDs or marks.
- Delete my data: the person's name in `mark_imports` is replaced by "Deleted user".

## Tests
- Phase 11 QA: `frontend/tests/e2e/qa-error-codes.spec.ts` (stand-in API) changes a mapping on a locked course file and checks the words.
- Calculation, no database: `api/tests/test_attainment.py`. It covers the worked example, the threshold boundary, weighting, pooling, the trend, rounding half up and exact comparison with targets.
- API and database: `api/tests/test_outcomes.py`. It covers:
  - the worked example end to end
  - all-or-nothing import with line-numbered errors
  - pseudonymised IDs
  - mapping changes
  - permissions
  - tenant isolation
  - locking after approval
  - name removal on deletion
- API: `api/tests/test_workflows.py` (phase 11): edits in and out of scope, the target range, the CLO lock, audit details; term dates, validation, ordering, isolation.
- Frontend unit: `frontend/tests/unit/outcomes.spec.ts`. It checks that the preview matches the worked example, that the sample files equal the API's test data and seed, and that `parseRowErrors` reads the server's refused rows.
- End to end: `frontend/tests/e2e/outcomes.spec.ts` covers the signed-out state.
- Live stack: `frontend/scripts/stack-outcomes-check.mjs` imports a check programme, imports both CSVs through the UI and checks every figure in the worked example. It also checks the refused file, a mapping edit, a CLO and a PLO edit, term dates (an end before the start refused), Arabic, the audit log and roles, then deletes the check programme.

## Role scoping and instructors (phase 11)
- The programme list and programme pages show only programmes in the caller's scope; mapping changes and marks imports need the course in scope (`404 not_found` otherwise). See [auth-and-roles.md](auth-and-roles.md).
- **Instructors tab**: each course is linked to the account that teaches it (`PUT /v1/courses/{id}/instructor`, Review right, the course in scope; candidates from `GET /v1/instructors`, id and name only). The link decides which courses Faculty see. A course whose imported name matched no account shows "Imported name: …" until it is linked. Audited as `instructorAssigned`.

## Known limits and next steps
- **Exit test (owner step):** a QA expert reviews and signs `docs/evaluation/attainment-worked-example.md` and answers its open questions. These are assessment weighting, the 50% threshold, how students without marks are handled, pooled versus averaged PLOs, and the default targets.
- Every assessment has equal weight. Weighted assessments would need a weight column and a rule change.
- Codes, Bloom levels and courses cannot be edited in the app. Re-import under a new programme code, or ask the operator.
- Term dates are matched to courses by the exact term name.
- Terms are ordered by import order, not by date.

## QA and security review fixes (phase 11, migration 0023)
- Mapping changes are refused with `409 course_file_locked` while the course's file is approved, like CLO edits. Both check the approval under the course's lock (`marks.lock_course`), which approval also takes, so an approval at the same moment goes first or after. Tests: `api/tests/test_review_fixes.py`.
