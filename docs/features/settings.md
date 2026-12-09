# Settings and data deletion

| | |
|---|---|
| Requirement IDs | EVD-3, rule 3.4 ("deletion must cover files, text, embeddings and backups"), NFR "deletion promise 7 days" |
| Phase | Frontend: 1 and 6 · Backend: 6 |
| Status | Frontend: built · Backend: built ("Delete my data", operator deletion of a university, backup expiry) |
| Owner roles | Every signed-in person deletes their own data. Whole universities: the operator, on the VM. |

## Purpose
A person can remove themselves and what they put into EQMS, and see when the last backup copy expires. The demo promise is "gone everywhere, backups included, within 7 days".

## User flows
1. Profile, institution defaults, notification preferences, and a roles matrix showing all six roles and four rights. Signed in, the name, sign-in email and university name are read-only: they come from the account and the university's registration, and there is no endpoint to change them here. A note says who can. (Before, they were editable and **Save changes** said "saved" while nothing was stored.) In demo mode they stay editable for the session. Since phase 11 the notification switches are kept on the server (`GET/PUT /v1/me/notification-preferences`, audited as `notificationPreferencesChanged`), so they follow the person to every browser. Two change what is sent today: **Evidence expiry** (the daily expiry reminder skips people who switched it off) and **Actions due** (reminders for corrective actions a person owns). **Early warnings** and **Weekly digest** are saved for when those emails exist; the screen says "Not sent yet".
2. **Privacy and data**, signed in (EVD-3):
   1. The panel says what will be deleted and that backup copies expire within 3 days.
   2. **Request deletion** opens a confirmation. **Yes, delete my data** deletes at once. The person is signed out and lands on the sign-in page with "Your account and data have been deleted. Backup copies expire by {date}." A confirmation email goes to the deleted address.
   3. The only active administrator of a university is refused, with a message to invite another QA Director or University Admin first. Nothing is deleted.
   4. On failure nothing is deleted, and the panel says so.
3. **Privacy and data**, demo mode: the request is recorded in the browser store with a due date 7 days later, and audited locally. **Reset demo data** clears this browser's demo records back to empty.

## Download my data (phase 11)
Settings → Privacy → **Download my data** (signed in) calls `POST /v1/me/export` and saves a JSON file in the browser. Nothing is stored on the server. The file holds:
- the profile and email choices;
- metadata of the evidence records the person created (code, title, type, programme, date, number of versions), but not the files or their text, which are the university's record;
- their decisions on AI verdicts;
- their own audit entries (action, target and time, at most 5,000). Details are left out because they can name other people.

The export is audited as `personalDataExported` (counts only).

## Retention (options, not automatic)
Nothing is deleted on a schedule except backups (3 days) and expired sign-in links and sessions, which go a day after they end (daily `purge-sign-ins`, phase 11). Records stay until a person deletes their data, an administrator deletes them, or the operator deletes the university. That is deliberate: accreditation needs records kept for a cycle (often 5 to 7 years), and the right period is the university's decision under its own regulator and data law. The options, if a university asks:

| Option | What it would do | Cost and risk |
|---|---|---|
| A. Keep until deleted (today) | Records stay; people can delete their own data; the operator can delete a university | Simple; the university owns the decision |
| B. Report only | A monthly email to administrators listing evidence and audit records older than N years, for them to review and delete | Small; no data lost by a wrong setting |
| C. Per-type periods | A retention period per record type (evidence, minutes, survey responses, audit log), deleted by a daily job after a warning email | Needs legal sign-off per university; a wrong period destroys accreditation evidence |
| D. Account inactivity | Accounts unused for N months are suspended, then erased like Delete my data | Can remove the only copy of someone's uploads; needs a warning flow |

Recommendation: stay with A, add B when a university asks, and treat C and D as owner decisions with legal review (`docs/pilot/legal-questions.md`).

## What is deleted
| Data | What happens |
|---|---|
| Documents the person created | Deleted with every version, extracted text chunk, vector, criterion link and AI verdict quoting them. Files are removed from disk after commit. |
| Versions they uploaded to someone else's document | The document stays. Their name on the version becomes "Deleted user". |
| Their name in the audit log and on review decisions | Replaced by "Deleted user". The entries stay, so the history of decisions stands. |
| Their faculty profile (phase 10) | Deleted with the account. Their name on curriculum approvals, questions and rubrics becomes "Deleted user"; the records stay. |
| Account, sign-in links, sessions | Deleted. The email address can be invited again. |
| Backups | Kept 3 days (`BACKUP_RETENTION_DAYS`), so no backup holds the data after `backupsClearBy`, inside the 7-day promise. For an immediate request the operator runs `backup.sh --purge-all` (`deploy/vm/OPERATIONS.md`). |

Kept: a `deletion_requests` row (pseudonymous user id, role, counts, dates) and a `deletionRequested` audit entry with counts and the backup expiry date, so the university can show the request was carried out.

## Frontend
- `features/settings/components/privacy-settings.tsx`: live and demo modes, confirmation dialog, error states
- `features/settings/use-delete-my-data.ts`: `POST /v1/me/deletion`, then `/sign-in?deleted=<date>`
- `app/sign-in/page.tsx`: the deletion notice (the date is checked against `YYYY-MM-DD`)
- Copy: `lib/i18n/{en,ar}/settings.ts` (`privacy.live`), `lib/i18n/{en,ar}/auth.ts` (`deleted`)
- `BACKUP_RETENTION_DAYS` and `DELETION_WINDOW_DAYS` in `lib/constants.ts`

## Backend
- Endpoint: `POST /v1/me/deletion` (`api/app/routers/me.py`; any signed-in user, CSRF header). See `docs/API_CONTRACT.md`.
- Service: `api/app/services/privacy.py`, which checks for the last administrator and calls `erase_user()`.
- Migration `0005_data_deletion.py`:
  - `erase_user(uuid)`, `SECURITY DEFINER`, owned by `eqms_owner`, executable by `eqms_app`. It works only inside the caller's university. The service roles still cannot update the audit log or delete users directly.
  - `deletion_requests` table (row-level security)
- Email: `emails.deletion_confirmed` (English and Arabic), kind `deletion_confirmed`. The log line carries the kind and outcome only.
- Operator, whole university: `python -m app.cli delete-university SLUG --confirm SLUG`. It deletes every tenant row by cascade and the university's files folder, and audits `universityDeleted` as a platform event with counts.
- Audit entries: `deletionRequested`, `universityDeleted`.

## Data and privacy
- The deletion record names no one. The confirmation email is sent once to the address being deleted, and is not stored outside the outbox or the mail server.
- Logs carry counts and codes only. `scripts/check-logs.sh` scans every container log for document text, identifiers, addresses and tokens.

## Tests
- `api/tests/test_privacy.py` (database):
  - deletion reaches files, text, vectors and the account
  - the name is gone from the audit log and the version uploader
  - another person's document stays
  - the session ends; the deletion is recorded; a confirmation email is sent
  - the last administrator is refused, and CSRF is required
  - `erase_user()` does not cross universities
  - `eqms_app` cannot rewrite the audit log or delete users itself
  - the operator deletes a whole university, rows and files, and university A is untouched
- `deploy/vm/scripts/deletion-check.sh` (stack, over the public URL):
  - upload, then text and vectors are stored
  - a backup holds the data
  - delete; the live system is clear
  - a backup older than the retention is removed by the next run, and a fresh backup holds nothing of the person
- `frontend/scripts/stack-deletion-check.mjs` (stack, browser): deletion from Settings, the sign-in notice, the session ends, and the email is sent
- `frontend/tests/e2e/auth-settings-admin.spec.ts` (demo mode)

## Known limits and next steps
- An administrator cannot yet delete another person's data from Administration. Today that is the person's own action, or the operator's for a whole university.
- `documents.owner_name` is free text ("QA Office"). If someone typed a person's name there, it is not changed.
- Access expiry (phase 9, [pilot.md](pilot.md)) ends a person's access on a date; it does not delete their data. Their data is deleted by their own request, or with the whole university by the operator (`delete-university`). Automatic deletion after expiry is not built.
