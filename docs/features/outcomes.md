# Outcomes (OBE)

| | |
|---|---|
| Requirement IDs | OBE-1, OBE-2 |
| Phase | Frontend: 0–1 · Backend: 7 |
| Status | Frontend: built; with no data source yet the screen shows the shared empty state (no sample records ship) · Backend: not built |
| Owner roles | Edit mapping and import marks: editor roles. Read only: External Reviewer, University Admin. |

## Purpose
Maintains PEO, PLO and CLO statements, the CLO-to-PLO mapping matrix with weights, and attainment calculated from marks.

## User flows
1. PEOs, PLOs (target, attainment, Bloom level) and CLOs in separate tabs.
2. **Mapping matrix** (OBE-1): set each CLO's contribution to each PLO (none, low, medium or high, weights 0 to 3). Changes persist and are audited.
3. **Attainment** tab: course-by-PLO heatmap against target, plus a term trend.
4. **Marks import** (OBE-2):
   1. Paste CSV with columns `student_id, course_code, assessment, clo_code, mark_percent`.
   2. Rows are validated; invalid ones are counted and skipped.
   3. CLO attainment is computed live: the share of students whose average mark on that CLO is at least 50%.

## Frontend
- Route: `app/(app)/outcomes/page.tsx`
- Components: `features/outcomes/components/*`
- Logic: `features/outcomes/utils.ts`: `parseMarksCsv`, `computeCloAttainment`, `ATTAINMENT_THRESHOLD_PERCENT`
- State: `lib/store/actions/outcomes.ts`

## Backend (not built)
- `GET/PUT /api/outcomes/mapping`
- `POST /api/marks/import`: validates, stores Mark rows keyed by pseudonymised student id
- `GET /api/attainment?course=`
- Tables: Program, Course, Outcome, Mapping, Assessment, Mark
- The attainment calculation must match `computeCloAttainment`, and a QA expert must confirm it (phase 7 exit test)

## Tests
- Unit (hand-checked sample): `frontend/tests/unit/outcomes.spec.ts`
- End to end: `frontend/tests/e2e/outcomes.spec.ts`

## Known limits and next steps
Imported marks are not yet stored, and the heatmap still shows sample values. PLO attainment rolled up from CLO weights comes in phase 7.
