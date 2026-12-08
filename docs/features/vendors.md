# Vendors

| | |
|---|---|
| Requirement IDs | GOV-1 (supplier oversight) |
| Phase | Frontend: 1 (screen), rebuilt in 10 · Backend: 10, slice 4 |
| Status | Built |
| Plan | With governance: the quality feature (Pro, Enterprise), through `GOVERNANCE_FEATURE` |

## What it includes
- A register of suppliers: name (unique in the university), service, internal owner (an account or a typed name such as "IT Office"), risk (low, medium, high), due diligence (pending or completed on a date), contract end (optional), next review date and notes.
- **Computed by the API on every read** (windows in `api/app/core/windows.py`):
  - Due diligence is **expired** 12 months after the date it was completed; the expiry date is shown.
  - The contract is **ending soon** within 90 days of its end date, **ended** after it, or has **no end date**.
  - The review is **overdue** once the next review date has passed.
- A summary: number of vendors, reviews overdue, due diligence expired, contracts ending soon.
- The public page shows a contact email for questions about suppliers (set by an administrator in Governance, Public page); it lists no vendors.

## Who can do what
- Everyone signed in reads the register.
- The Edit right adds and edits vendors.
- The Approve right removes them.

## Rules kept from earlier phases
- Tenant table with row-level security (migration 0013).
- Audit: `vendorAdded`, `vendorUpdated` (changed field names only), `vendorRemoved`; never notes or names.
- "Delete my data" replaces a linked owner's name with "Deleted user" and removes the link.

## Files
- API: in the governance router and service (`/v1/governance/vendors`), `api/app/models/governance.py` (`Vendor`)
- Frontend: `features/vendors/*`, `app/(app)/vendors/page.tsx`

## Tests
- `api/tests/test_governance.py::test_vendors_with_computed_states`
- `frontend/tests/unit/governance.spec.ts` (summary and tones)
- `frontend/scripts/stack-governance-check.mjs` (expired due diligence, contract ending soon, review overdue)

## Known limits
- Vendors are not in the bell or on the dashboard; the register's summary shows what is due.
- No file is attached to a vendor; due-diligence documents stay in the evidence library.
