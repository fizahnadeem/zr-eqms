# Pilot readiness: access expiry and the real-data gate

| | |
|---|---|
| Requirement IDs | 1.6 data rules; AUTH-2 (time-limited reviewers); NFR security |
| Phase | Frontend: phase 9 · Backend: phase 9 |
| Status | Frontend: built · Backend: built. Real data still needs the owner steps in `docs/pilot/README.md` |
| Owner roles | Administrators (QA Director, University Admin) set and see access end dates and the pilot status. The operator records or withdraws the written approval and the university's end date. Everyone sees the data-mode banner. |

## Purpose
Keep the demo honest and make a real pilot possible. Every workspace is "synthetic data only" until both the
installation and a signed approval allow real data, and the app says so where people add data. External
reviewers' access always ends, and any person's or a whole university's access can end on a chosen day.

## User flows
1. **Invite a reviewer.** Administration, Users, Invite: role External Reviewer. "Last day of access" may stay
   empty (30 days from today) or be any day up to 90 days ahead. The list shows "Access ends" for each person.
2. **Change or remove an end date.** In the user's row, "Change" opens a dialog with the date; "No end date" is
   offered except for External Reviewers. Changing a role to External Reviewer applies the 30-day default.
3. **Reminder.** 7 days before the last day, the person receives one email (per end date). Inside 14 days, a
   banner on every page says when access ends.
4. **Access ends.** After the last day (UTC), open sessions stop at the next request, a new sign-in link is not
   sent, and the user list shows "Access ended". An administrator can give a new date. Nothing is deleted: the
   person's data stays until they delete it themselves or the operator deletes the university.
5. **University end.** The operator runs `set-access-end <slug> --on <day>`; everyone at that university gets
   the reminder and loses access after that day, whatever their own end date. The university's data stays until
   the operator runs `delete-university`.
6. **Real data.** The operator sets `REAL_DATA_ALLOWED=true` on a real site, then records the signed approval
   with `approve-real-data`. The banner disappears and Administration, Pilot readiness shows "Approved for real
   data" with the references. `revoke-real-data` restores the banner and keeps the record.

## Frontend
- Route: `/admin` (tabs Users and Pilot readiness; the Pilot tab appears only when signed in to a live workspace).
- Components: `features/admin/components/invite-user-dialog.tsx` (access date), `access-end-dialog.tsx`,
  `users-panel.tsx` (Access ends column), `pilot-panel.tsx`; `components/layout/workspace-notices.tsx` (banners
  under the top bar); `features/pilot/synthetic-data-notice.tsx` (in the evidence upload dialog and the marks
  import).
- State: `features/admin/use-admin-data.ts` (`setAccessEnd`), `GET /api/v1/pilot` in the panel; the session's
  `dataMode` and `accessExpiresAt` drive the banners.
- Rules: `features/admin/utils.ts` `accessEndProblem` mirrors the API (past day, more than 90 days, missing for
  reviewers); `lib/constants.ts` holds 30, 90 and the 14-day banner window.
- Permissions: the Users and Pilot tabs need `administer`.
- States covered: loading, error with retry, no approval, no end date, ended.
- i18n: `lib/i18n/{en,ar}/admin.ts` (`accessEnd`, `pilot`, `users`), `lib/i18n/{en,ar}/shell.ts` (`notices`).
- Demo mode (signed out): no banners; the store invite accepts the date.

## Backend
- Endpoints:
  - `GET /v1/pilot` (Administrator): `{dataMode, installationAllowsRealData, universityAccessExpiresOn, approval}`.
  - `GET /v1/users`, `POST /v1/users`, `PATCH /v1/users/{id}`: `accessExpiresOn` (last day, inclusive; `null`
    clears it on PATCH; omitted keeps it) and `accessExpired`. Errors: 422 `access_end_required` (reviewer
    without an end), 422 `access_end_invalid` (past, or more than 90 days for a reviewer), with
    `fields: ["accessExpiresOn"]`.
  - `GET /v1/auth/me` adds `dataMode` (`synthetic` or `real`).
- Storage: an end day is stored as the next midnight UTC in `users.access_expires_at` (phase 3) and
  `universities.access_expires_at`. Migration `0009_pilot_readiness`: `users.access_reminded_for` (the end a
  reminder was sent for), `universities.real_data_since`, and the table `real_data_approvals` (one approval in
  force per university, a unique partial index; the app role may only read it).
- Services: `app/services/access.py` (end-date rules, reminders), `app/services/pilot.py` (gate, approval,
  revocation, university end, status).
- Configuration: `REVIEWER_ACCESS_DEFAULT_DAYS` (30), `REVIEWER_ACCESS_MAX_DAYS` (90), `ACCESS_REMINDER_DAYS`
  (7), `REAL_DATA_ALLOWED` (false). With `REAL_DATA_ALLOWED` the API refuses to start unless the site is real
  (`Settings.real_data_problems`).
- Operator commands (`app/cli.py`): `send-access-reminders` (daily via `scripts/reminders.sh`),
  `set-access-end`, `approve-real-data`, `revoke-real-data`, `pilot-status`.
- Tenant isolation: the approvals table has row-level security; `/v1/pilot` reads only the caller's university.
- Audit entries: `accessChanged` (from, to), `universityAccessChanged`, `realDataApproved` (references only,
  not the approver's name), `realDataRevoked` (reason).

## AI behaviour
None. The approval requires a human check of AI labels, including an Arabic reader (`docs/pilot/README.md`).

## Data and privacy
The approval holds the approver's name and role; it is shown to the university's administrators and kept after
withdrawal for the record. It is deleted with the university (`delete-university`, cascade). The audit log
holds only references. Reminder emails carry the last day and the sign-in address, nothing else.

## Tests
- Unit: `frontend/tests/unit/pilot.spec.ts` (end-day conversion, end-date rules).
- End to end: `frontend/tests/e2e/security-headers.spec.ts`; the admin and accessibility specs cover the
  changed screens in demo mode.
- Backend: `api/tests/test_pilot.py` (rules, real-site check, reviewer ends and loss of access, reminders once
  per end, university end, gate approve and revoke, isolation, 403 for faculty, the app role cannot write
  approvals); `api/tests/test_route_security.py`.
- Stack: `frontend/scripts/stack-pilot-check.mjs` against the local stack.

## Known limits and next steps
- End dates are whole days in UTC. A university far from UTC loses access a few hours earlier or later than
  local midnight.
- The approval is recorded by the operator from a signed paper or PDF form. There is no in-app signature.
- The reminder window (7 days) is one setting for everyone.
