# Report builder

| | |
|---|---|
| Requirement IDs | GOV-1 (report builder) |
| Phase | Frontend and backend: phase 11, slice 9 (2026-12-12) |
| Status | Frontend: built · Backend: built. Regulator-layout PDF and Word reports: planned ([governance.md](governance.md)) |
| Owner roles | QA Director, Dean, Programme Coordinator (Review right) build, run, export and save reports. Saved reports are shared within the university; the author or the Administer right changes or deletes one |

## Purpose
Answers ad hoc questions across the modules without waiting for a new screen: "which evidence expires before the visit?", "how many major findings are still open?", "which critical risks have no review date?". A report is a choice of records, columns, filters and an optional count, run on the live records; it can be saved to run again and exported as CSV.

## User flows
1. **Reports** in the sidebar. Choose the records: Evidence, Accreditation criteria, Findings, Corrective actions, Risks or KPIs. Datasets outside the plan are shown as "not in your plan" and cannot be chosen (the quality datasets need `quality`).
2. Tick the columns (the first three are ticked to start). Add up to ten filters: a column, a condition (text: contains, is; choices: is, is not; dates: before, after; numbers: at least, at most; yes/no: is) and a value. Optionally **Count by** a column, and sort by a column, ascending or descending (empty cells last).
3. **Run report**: the table shows the first 500 rows with the total; the counts per value appear above it. **Export CSV** downloads all matching rows (up to 20,000), formula-safe, with a byte order mark for Excel. Each export is audited.
4. Name it and **Save report**. Saved reports are listed on the side for everyone with the Review right in the university; open one to load it; its author or an administrator saves changes, saves it as a new one or deletes it.

## Frontend
- Route: `app/(app)/reports/page.tsx` (sidebar entry after Governance)
- Components: `features/reports/components/reports-view.tsx`; types and helpers `features/reports/types.ts`; data `features/reports/use-reports.ts`
- Permissions: signed out, the shared empty state; without the Review right, a notice that reports are for reviewers
- States: loading, error with retry, no datasets, no filters, no rows, truncated result, saved list empty; inline error messages for no columns, no name, a taken name, an invalid filter
- i18n: `lib/i18n/{en,ar}/reports.ts` (every column, condition and value worded in both languages); dates and numbers in the reader's locale

## Backend
- `GET /v1/reports/datasets`, `POST /v1/reports/run`, `POST /v1/reports/export`, `GET|POST /v1/reports/saved`, `PUT|DELETE /v1/reports/saved/{id}` (`api/app/routers/reports.py`, `api/app/services/reports.py`, `api/app/schemas/reports.py`); see `docs/API_CONTRACT.md`
- Safety: the catalogue of datasets and columns is fixed in `services/reports.py`; rows come from fixed loaders under row-level security and are filtered, sorted and counted in Python. No SQL is built from the request. Unknown columns, operators that do not fit a column and unparseable values are refused with `422 report_invalid` and the offending parts in `fields`.
- Scope: Evidence follows the caller's programme scope (university-wide documents plus their programmes'); criteria, findings, actions, risks and KPIs are university-wide, as on their screens
- Tables: `saved_reports` (migration 0021): name unique per university, dataset, the definition as JSON, author and label. Rows are never stored
- Audit: `dataExported` (target `report:<dataset>`, with row and column counts), `reportSaved`, `reportDeleted` (dataset and column count). Never names, titles or values

## Data and privacy
A saved report holds a definition only (dataset, column keys, filter values typed by the author). Filter values could contain a name if someone types one; they are shown only to reviewers in the same university. "Delete my data" replaces the author's name on saved reports with "Deleted user".

## Tests
- Backend: `api/tests/test_report_builder.py` (catalogue, filters, grouping, sorting, validation errors, CSV export and its audit, Review right, isolation, plan gate; saved reports shared, unique names, author or administrator changes, isolation, audit)
- Unit: `frontend/tests/unit/report-builder.spec.ts` (starting definition, default filters, empty filters dropped, words in both languages)
- Live stack: `frontend/scripts/stack-governance-check.mjs` step 6c (evidence counted by type, saved, exported and audited, listed in Arabic); `stack-crawl-check.mjs` (every role, English and Arabic)

## Known limits and next steps
- Tables and CSV only: no charts, no scheduled or emailed reports, no joins across datasets.
- Regulator-layout documents (self-study, KPI and attainment reports as PDF or Word) wait for the regulators' official templates and a document library (a new dependency, owner approval).
- Outcomes (attainment) and surveys are not datasets yet: their figures already have their own screens and exports.
