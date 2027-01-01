# Administration and audit log

| | |
|---|---|
| Requirement IDs | AUTH-2, NFR "every change and approval is audited" |
| Phase | Frontend: 1, 3, 9 and 10 · Backend: 3, 9 and 10 |
| Status | Frontend: built · Backend: built (users, audit log with filters and paging, server CSV exports) |
| Owner roles | QA Director, University Admin |

## User flows
1. **Users**:
   1. **Invite user** opens a dialog. Name, work email and role are required; program is optional. The person receives a bilingual email and signs in with a single-use link. An address that already has an account gives "This address already has an account". The answer is the same for every university, so it reveals nothing about others.
   2. Change a user's role from the row's role menu.
   3. **Suspend** a user, which ends their access on their next request, or **Reactivate** them. A reactivated user who never signed in goes back to `invited`.
   4. Your own row is marked "You". You cannot change your own role or suspend yourself.
   5. Every change is audited and confirmed with a toast.
   6. **Clear SSO link** (phase 10, AUTH-3, signed in only): shown on the row of someone linked to a university
      sign-in account. After a confirmation, EQMS forgets the link, audits `ssoLinkCleared` and emails the person.
      Their role, sessions and the sign-in mode do not change. Their next university sign-in links again, only with
      a verified email. See [sso.md](sso.md).
   7. **Access ends** (phase 9): the invite dialog takes an optional last day of access; External Reviewers always get one (30 days when left empty, 90 at most). The list shows each person's last day or "Access ended", and "Change" in the row sets or removes it. See [pilot.md](pilot.md).
2. **Audit log**: an append-only list of audited actions, newest first. Signed in (phase 11): filter by action, person (part of the name) and date range, 50 entries a page with **Load more**, and **Export these entries** as CSV with the same filters.
3. **Exports**: users or audit log as CSV (UTF-8 with BOM). Signed in, the server builds the file from the full records (`POST /v1/exports/{dataset}`, Administer right) and audits it as `dataExported` with the row count. Cells starting with `=`, `+`, `-`, `@`, a tab or a carriage return get a leading apostrophe, so spreadsheets open them as text (formula injection). Demo mode builds the file in the browser with the same guard (`lib/csv.ts`); a cell holding a comma, a quote, a line feed or a carriage return is quoted, so a lone `\r` cannot split a row (security review I4, `tests/unit/reporting.spec.ts`).
4. **Pilot readiness** (phase 9, signed in only): whether the workspace may hold real data, the written approval in force, the university's access end and the checklist before real data. Read-only; the operator records approvals. See [pilot.md](pilot.md).
5. **Plan and billing** (phase 10, signed in only): the university's plan, what it includes, users and storage used, and sent invoices, read-only; `?tab=plan` opens it (the invoice email links there). Changes go to info@zircomium.com. See [plans.md](plans.md). Inviting or reactivating beyond the plan's users is refused with a message.
6. **Single sign-on** (phase 10, AUTH-3, signed in only): read-only. It shows:
   - the mode, provider type, email domains and last successful university sign-in;
   - that a university sign-in lasts at most 8 hours, and that suspending someone ends their access at once;
   - who keeps the emailed link;
   - how to clear a link.

   Changes go to the support address. See [sso.md](sso.md).

When signed in, a notice says the data is live. Users and the audit log come from the API, which writes the audit entries in the same transaction as the change. In demo mode the same screen reads and writes the client store (`updateAudited` in `lib/store/eqms-store.ts`).

## Frontend
- Route: `app/(app)/admin/page.tsx`
- Components (`features/admin/components/`):
  - `admin-view.tsx`
  - `users-panel.tsx`
  - `invite-user-dialog.tsx`
  - `audit-log-panel.tsx`
  - `data-exports-panel.tsx`
  - `plan-panel.tsx` (phase 10)
  - `sso-panel.tsx`, `clear-sso-dialog.tsx` (phase 10, AUTH-3)
- Data: `features/admin/use-admin-data.ts` chooses between the API (signed in) and the store (demo). It covers loading and error states, with a retry.
- Demo writes: `lib/store/actions/admin.ts` (`changeUserRole`, `inviteUser`, `setUserStatus`)
- Permissions: `canAdminister`. Other roles see "Administration is limited to QA Directors and University Admins", and `use-admin-data.ts` makes no API call for them (it used to request users and the audit log anyway, and log two 403s on every visit).
- Audit action names: `features/admin/types.ts` (`AUDIT_ACTIONS`). Unknown names from the API are shown as they are.

## Backend
- **Endpoints** (`api/app/routers/users.py`; all need `qaDirector` or `universityAdmin` and the CSRF header):
  - `GET /v1/users`
  - `POST /v1/users`
  - `PATCH /v1/users/{id}`
  - `GET /v1/audit-log`

  See `docs/API_CONTRACT.md`.
- **Tenant isolation**: every query runs in `tenant_session(university_id)` as `eqms_app` under row-level security. Another university's user is not found (404), never "forbidden".
- **Audit entries** (`services/audit.py`):
  - written: `userInvited`, `roleChanged`, `accountSuspended`, `accountReactivated`
  - `signedIn` and `signedOut` come from sign-in
  - since phase 10 the Super Admin's changes to the university appear here too, by "{name} (zircomium)": `universityCreated`, `regulatorAllocated`, `regulatorRemoved`, `frameworkActivated`, `frameworkDeactivated` ([regulators.md](regulators.md)), and `planChanged`, `invoiceCreated`, `invoiceSent`, `invoicePaid`, `invoiceVoided` ([plans.md](plans.md)); academics writes 16 actions of its own ([academics.md](academics.md)); University Admins no longer import frameworks
  - `deletionRequested` comes from "Delete my data" (actor "Deleted user", counts only; [settings.md](settings.md)); `universityDeleted` is an operator event with no university, so no university sees it
  - after "Delete my data", that person's past entries show "Deleted user" as the actor
  - each entry records actor id and name, action, target and time, and never document text
- **Table**: `audit_log` (append-only; no role has UPDATE or DELETE). `university_id` is nullable only for actions without a tenant: operator events and, since phase 10, Super Admin sign-ins and catalogue changes (shown in the console's Activity page, never to a university).

## Tests
- Backend: `api/tests/test_users_isolation.py`:
  - admins see only their own university's users and audit log
  - changing another university's user gives 404
  - only administrators manage users (403 otherwise)
  - invitations need CSRF, send an email and are audited
  - role changes are audited; changing yourself gives 409
  - suspension ends open sessions at once
- End to end (`frontend/tests/e2e/auth-settings-admin.spec.ts`):
  - access restricted by role
  - role change audited
  - exports logged
  - invite with validation, audited
  - suspend and reactivate, audited
- Stack: `frontend/scripts/stack-auth-check.mjs` (live invite, suspend, reactivate and audit rows); `frontend/scripts/stack-crawl-check.mjs` (no API errors on the screen for any role)

## Colleges and scope (phase 11)
- **Colleges tab** (live): add and remove colleges, and put each programme in its college. Audited as `collegeCreated`, `collegeDeleted`, `programCollegeChanged`.
- **Users → Scope** (live, Deans and Programme Coordinators): a Dean gets one college; a Programme Coordinator gets programmes. Audited as `scopeChanged`. Until then a Dean or Coordinator sees no programmes.
- Who sees what: [auth-and-roles.md](auth-and-roles.md).

## Known limits and next steps
- The audit log export stops at 50,000 rows; narrow the dates for more.
- The rate of exports is not limited; each one is in the audit log.
- Every module with a backend writes its audit entries in the API, in the same transaction as the change. Only demo mode (no session) and the modules still without a backend (governance and vendors, until slice 4) use the client store.
