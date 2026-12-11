# KPIs

| | |
|---|---|
| Requirement IDs | KPI-1 |
| Phase | Frontend: 1, 8 · Backend: 8 |
| Status | Built (phase 8). Signed in, the screen and the dashboard card read and write the database through the API. Signed out they show an empty state. Six sample KPIs with values are seeded on the server for the demo university. |
| Owner roles | Read: everyone in the university. Record values: Edit right (QA Director, Dean, Programme Coordinator, Faculty). Add KPIs: Administer right (QA Director, University Admin). |

## Purpose
The university's indicators, each with a target. Values are recorded per period, and a missed target can become a finding. A later value that meets the target is how a KPI finding shows its actions worked ([audits.md](audits.md)).

## User flows
1. **Library** tab: cards filtered by category (teaching, research, students, governance). Each card shows the latest value, the target with its direction (≥ or ≤), the frequency, the owner role, and status in words and an icon: on target, below target or no value yet.
2. **Targets and trends** tab, one KPI at a time:
   - Latest, target, gap to target (positive is better, in either direction) and owner.
   - A bar per period with a target line, and a table with every value, its status and who recorded it.
   - **Record a value** (Edit right): period, value and an optional note. Recording a period that already has a value replaces it; the audit log keeps both values.
   - **Raise a finding** (Edit right) when the latest value misses the target. The statement is pre-filled, for example "Retention was 80.5% in 2025, against a target of 85%."
3. **Add KPI** (Administer right): code, name, category, unit (percent, number or ratio), better when higher or lower, target, frequency and owner role.
4. **Dashboard** (a dashboard per role): **My KPIs** lists the KPIs owned by the user's role. QA Director and University Admin see all of them. See [dashboard.md](dashboard.md).

Recording a value adds a "KPI measured" step, with on target or not, to the history of every open finding raised from that KPI.

## Frontend
- Route: `app/(app)/kpis/page.tsx` → `features/kpis/components/kpis-view.tsx`
- Components: `kpi-library.tsx`, `kpi-trends.tsx`, `kpi-bar-chart.tsx` (target line, plus a table), `kpi-value-form.tsx`, `kpi-form-dialog.tsx`, `kpi-status-badge.tsx`
- Data: `features/kpis/use-kpis.ts` (`useKpis(mine, includeRetired)`, with `update` and `setRetired` since phase 11)
- Phase 11: `kpi-form-dialog.tsx` also edits (code and unit locked); each library card has Edit and Retire, or Restore, for administrators; "Show retired KPIs" lists retired ones with a Retired badge. Retired KPIs never appear in Trends or on the dashboard.
- Logic: `features/kpis/utils.ts` (`formatKpiValue`, `gapToTarget`, `missedTargetStatement`)

## Backend
- Routes (`api/app/routers/quality.py`): `GET /v1/kpis?mine=&includeRetired=`, `POST /v1/kpis`, `POST /v1/kpis/{id}/values`, and since phase 11 `PATCH /v1/kpis/{id}`, `POST /v1/kpis/{id}/retire` and `/restore` (Administer right). Full details in `docs/API_CONTRACT.md`.
- Service: `services/kpis.py`
- Tables (migration 0008): `kpis` (code unique per university), `kpi_values` (one per KPI and period). Values are `numeric(12,2)`.
- Audit actions: `kpiCreated` (target, direction), `kpiValueRecorded` (period, value, previous value, on target), and since phase 11 `kpiUpdated` (`from` and `to` per field; a new name is recorded only as changed), `kpiRetired`, `kpiRestored`.
- Phase 11 (migration 0018): `kpis.retired_at`. Recording a value on a retired KPI answers `409 kpi_retired`.
- Delete my data: the person's name on recorded values is replaced by "Deleted user".

## Tests
- API: `api/tests/test_quality.py`: permissions, replacing a period, lower-is-better, `mine` per role, isolation
- API: `api/tests/test_workflows.py` (phase 11): edit, retire, restore, values refused while retired, audit trail, isolation
- Frontend unit: `frontend/tests/unit/quality.spec.ts` (gap to target, units, finding statement)
- End to end: `frontend/tests/e2e/quality.spec.ts` (signed out)
- Live stack: `frontend/scripts/stack-loop-check.mjs` adds a KPI, records a missed and then a met value, edits its target, retires it (a value is refused), restores it, and checks the dashboard card and the audit log.

## Known limits and next steps
- The code and the unit cannot change once values exist (history depends on them); add a new KPI and retire the old one instead.
- No external benchmarks, and no "ask your data" questions. The phase 1 mock-ups of both were removed.
- Periods are free text, shown in the order they were first recorded.
- Ownership is by role, not by person or college.
