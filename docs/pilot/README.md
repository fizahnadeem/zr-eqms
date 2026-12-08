# Pilot readiness (phase 9)

What must be true before a university puts **real** student, staff or university records into EQMS
(requirement 1.6), what the software already does, and the steps that only people can take. Until every row
below is done and the written approval is recorded, the installation holds **synthetic data only**, and the app
says so on every page.

## How the gate works

Real data needs two locks, both opened on purpose:

1. **The installation.** `REAL_DATA_ALLOWED=true` in `deploy/vm/.env`. The API refuses to start with it unless
   the site is configured as a real site: `ENVIRONMENT=production`, an https `PUBLIC_URL` that is not
   localhost, `NOTIFIER=smtp`, `DEV_SIGN_IN` off, `SESSION_COOKIE_SECURE` on, and `LOG_LEVEL` other than
   `DEBUG`. The demo installation leaves it `false`.
2. **The university.** A written approval, signed by the university's authorised person and recorded by the
   operator with `approve-real-data` (form: [real-data-approval.md](real-data-approval.md)). It is stored in
   `real_data_approvals`, which the app can read but never change, and it shows under Administration, Pilot
   readiness.

The workspace shows "Approved for real data" only when both are true. Otherwise every page shows a "Synthetic
data only" banner, and the evidence upload and marks import repeat it. Withdrawing the approval
(`revoke-real-data`) puts the banner back at once. The record stays, with the reason.

## Checklist (requirement 1.6)

| # | Item | Who | Status | Evidence |
|---|---|---|---|---|
| 1 | Legal and residency review: where data is held and processed (VM, backups, Vertex AI region, email provider) is allowed for the university's country and the university's own rules | Owner, with a lawyer | **Open** | Review reference, recorded as `legalReviewRef`. Questions to start from: [legal-questions.md](legal-questions.md) |
| 2 | Signed data-processing agreement between the university and zircomium | Owner and university | **Open** | Agreement reference, recorded as `agreementRef` |
| 3 | Deletion works: a person's data (EVD-3, `POST /v1/me/deletion`), an evidence file (gone from backups after the retention days), a whole university (`delete-university`) | Software, checked by operator | **Done** in software (phases 3 and 6, tested). Show it on the pilot installation. | `api/tests`, `deploy/vm/OPERATIONS.md` section on deletion |
| 4 | Access expiry: reviewers always time-limited (30 days by default, at most 90); any person's or the whole university's access can end on a date; reminder email 7 days before. Ending access does not delete data (that is item 3) | Software | **Done** (phase 9, tested) | `docs/features/pilot.md`, `api/tests/test_pilot.py` |
| 5 | Security review | Software team; independent test by owner | **Internal review done**. Independent penetration test **open** | [security-review-2026-12.md](../security/security-review-2026-12.md), recorded as `securityReviewRef` |
| 6 | Human check of AI labels and verdicts, including an Arabic reader | Owner arranges reviewers | **Open** | Sample checked and the reviewers' notes, recorded as `labelCheckRef`. See "AI label check" below |
| 7 | Written approval for real data, signed by the university's authorised person | University, recorded by operator | **Open** (phase 9 exit test) | `pilot-status <slug>` shows `"dataMode": "real"` |
| 8 | Only if the university will use single sign-on: one supervised sign-in against its real identity provider (Optional mode, a real staff account), before switching to Required | Owner, with the university's IT contact | **Open** (built and tested against a stand-in only) | Date and provider type in the pilot notes; [sso.md](../features/sso.md), OPERATIONS.md section 11 |

## AI label check (item 6)

Take a sample of at least 30 evidence files with AI criterion suggestions and 20 criterion verdicts, half of them
in Arabic, from the pilot university's own kind of documents (still synthetic or anonymised until approval). Two
readers, one fluent in Arabic and one in English, each mark every label "right", "partly right" or "wrong", and
note any wording that a quality officer would misread. Record the counts and the notes in one document; its
reference goes into the approval. The pilot does not start if the readers find wrong labels that would change a
decision and the cause is not understood.

## Operator commands

Run from `deploy/vm`, as for other operator commands (in platform mode add
`-f platform/compose.yaml --env-file .env`). Each prints the university's pilot status as JSON (without the
approver's name).

| Task | Command |
|---|---|
| Status | `docker compose run --rm --no-deps migrate python -m app.cli pilot-status <slug>` |
| End the university's access after a day (inclusive) | `... python -m app.cli set-access-end <slug> --on 2027-06-30` |
| Remove the university's end date | `... python -m app.cli set-access-end <slug> --none` |
| Record the written approval | `docker compose run --rm --no-deps -v "$PWD/approval.json:/tmp/approval.json:ro" migrate python -m app.cli approve-real-data <slug> /tmp/approval.json` |
| Withdraw it | `... python -m app.cli revoke-real-data <slug> --reason "Pilot ended"` |
| Send access reminders now (also daily in `scripts/reminders.sh`) | `docker compose exec api python -m app.cli send-access-reminders` |

`approve-real-data` refuses when the installation does not allow real data, when an approval is already in
force, or when the approval date is in the future. Every command writes an audit entry the university's
administrators can see.

## After approval

- Keep the approval's conditions. If the agreement, the hosting region or the AI provider changes, withdraw the
  approval and record a new one.
- Re-run the security checks after each release (security review, "How to repeat this review").
- The university's administrators see the approval and the checklist under Administration, Pilot readiness.
