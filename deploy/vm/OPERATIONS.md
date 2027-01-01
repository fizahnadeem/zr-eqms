# Operating the demo (phases 6 and 9)

Email, deletion, backups, monitoring, releases and the acceptance run. This page is for whoever runs the VM. Claude wrote the scripts and has no access to the VM, the cloud project or DNS. Every step on the server is yours.

| Task | Script | When |
|---|---|---|
| Back up the database and evidence files, encrypted, kept 3 days | `backup/backup.sh` | nightly 02:45 (`eqms-backup.timer`) |
| Prove the newest backup restores | `backup/test-restore.sh` | weekly, Sunday 05:00 (`eqms-restore-test.timer`) |
| Restore for real | `backup/restore.sh <file>` | when needed |
| Health, containers, out-of-memory kills, disk, memory, backup age, job queue | `monitor/monitor.sh` | every 5 minutes (`eqms-monitor.timer`) |
| Release a tag; go back | `scripts/release.sh <tag>`, `scripts/rollback.sh` | per release |
| Email uploaders whose evidence expires within 30 days (unless they switched it off), owners of corrective actions due within 7 days or overdue (unless they switched "Actions due" off; phase 11), people whose access ends within 7 days, and Super Admins when a single sign-on client secret ends within 30 or 7 days; delete expired sign-in links and sessions (phase 11) | `scripts/reminders.sh` | daily 07:00 (`eqms-reminders.timer`) |
| Delete a whole university | `python -m app.cli delete-university` | on request |
| End a university's access; record or withdraw the written approval for real data | `python -m app.cli set-access-end`, `approve-real-data`, `revoke-real-data`, `pilot-status` (section 9) | pilot start and end |
| Add a zircomium Super Admin, or give one a new authenticator key; import a regulator's framework version | `python -m app.cli add-platform-admin`, `import-framework --regulator` (section 10) | when staff join; when a regulator publishes a version |
| Create, keep and rotate the encryption key for stored secrets; check that every encrypted value decrypts | `SECRET_ENCRYPTION_KEY` in `.env`; `python -m app.cli rotate-encryption-key`, `check-secrets` (section 11) | before the first deploy of phase 10; yearly or when staff leave |
| Demo acceptance (phase 6 exit test) | `scripts/acceptance.sh` | before inviting anyone, after each release |

All scripts run from `deploy/vm` and read `deploy/vm/.env`. First deployment on a Google Cloud VM: [docs/DEPLOY_GCP.md](../../docs/DEPLOY_GCP.md).

## 1. Layout: on its own, or on the shared platform

| `EQMS_MODE` | What runs | Use it for |
|---|---|---|
| `standalone` (default) | `docker-compose.yml`: EQMS's own Caddy and Postgres plus web, api and worker | a laptop, or a VM with no other agent |
| `platform` | `platform/compose.yaml`: web, api and worker only, behind the shared `zr-platform` Caddy and Postgres from the recruitment-screening agent (architecture 2.10) | the `zr-demo` VM, next to the HR agent, which already holds ports 80 and 443 |

**Where Caddy listens (standalone).** `docker-compose.yml` binds Caddy's ports to `CADDY_BIND_ADDRESS`, default `127.0.0.1`: on a laptop only that computer reaches the stack, even with plain `docker compose up` (`deploy/local/eqms.ps1` also writes it into `.env`). The VM must set `CADDY_BIND_ADDRESS=0.0.0.0` in its `.env`; `release.sh` and `rollback.sh` stop if it is unset (`scripts/require-bind.sh`). One-click sign-in (`DEV_SIGN_IN`) works only with a loopback bind, and the API refuses to start with `DEV_SIGN_IN=true` on any other bind (security review, L2).

**Owner decision: VM size.** Container limits add up to about 4.7 GB with both agents on one VM: the platform's Caddy and Postgres 0.9, HR 1.9, EQMS 1.9. Measured use is far lower: EQMS's web, api and worker used under 200 MB through the whole acceptance run. Architecture 2.10 says to move to 8 GB before a second agent. Decide before the second agent goes on the VM, and check the price in the console. Resizing needs a VM stop.

Both layouts passed the full acceptance run on a workstation (section 8). Platform mode was tested against a stand-in of `zr-platform` built the same way.

### Moving onto the shared platform (you, on the VM)
1. Clone this repository to `/srv/zr/agents/eqms`, as the HR agent's `DEPLOY.md` step 2 does, with its own read-only deploy key.
2. Write `deploy/vm/.env` (mode 600) from `.env.example`:
   - `EQMS_MODE=platform`, `EQMS_HOST`, `PUBLIC_URL=https://<EQMS_HOST>`, `AUTH_REQUIRED=true`
   - new random passwords for the four `EQMS_*_PASSWORD` values (24+ letters and digits) and for `PROXY_SECRET`
   - `POSTGRES_PASSWORD` is not used in this mode
3. Create the database and roles on the shared Postgres: `bash platform/add-eqms-db.sh`.
   The shared Postgres must also keep row values out of its log, as the standalone one does: `log_error_verbosity=terse` (with `log_statement=none` and `log_min_error_statement=panic`) in the zr-platform Postgres command or `postgresql.conf`. It is a platform change for every agent: add it in `/srv/zr/platform/compose.yaml` and the recruitment-screening repository, then restart that Postgres. Check with `docker exec zr-platform-postgres-1 psql -U zr_admin -Atc "SHOW log_error_verbosity"` (expect `terse`).
4. Shared Caddy. These are platform changes, so apply them to the platform's files under `/srv/zr/platform`:
   - copy `platform/eqms.caddy` to `/srv/zr/platform/sites/`
   - add `EQMS_HOST=<host>` to `/srv/zr/platform/.env`
   - add `EQMS_HOST: ${EQMS_HOST:?}` to the caddy service's `environment` in `/srv/zr/platform/compose.yaml`
   - `docker compose up -d caddy` there
   - also commit the same change to the recruitment-screening repository, where the platform files live
5. DNS at Spaceship: an A record for `EQMS_HOST` pointing to the VM's static IP.
6. Build and start, from `deploy/vm`:
   ```sh
   docker build -t eqms-web:local ../../frontend
   docker build --target runtime -t eqms-api:local ../../api
   docker build --target runtime -t eqms-worker:local ../../worker
   docker compose -f platform/compose.yaml --env-file .env up -d --no-build
   ```
   After the first time, use `scripts/release.sh` (section 7).
7. First administrator: `docker compose -f platform/compose.yaml --env-file .env run --rm --no-deps migrate python -m app.cli add-user <you> "<name>" qaDirector`.
8. Install the timers (section 3) and run the acceptance (section 8).

The platform's Caddy does not set `strict_sni_host`, which this stack's own Caddyfile does. That is a suggested platform change, not required for the demo.

## 2. Email
Sign-in links, invitations, deletion confirmations, evidence expiry reminders and monitor alerts all go through the same SMTP settings. Google Cloud blocks port 25. The app refuses port 25 and plain text, and checks the server certificate.

1. Collect the Spacemail SMTP settings and check SPF, DKIM and DMARC. The recruitment-screening agent's `deploy/vm/EMAIL.md` has the checklist; the same mailbox and DNS records serve both agents.
2. In `.env`: `NOTIFIER=smtp`, `SMTP_HOST`, `SMTP_PORT=587`, `SMTP_SECURITY=starttls`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` (the same mailbox), `ALERT_EMAIL`. Restart: `docker compose up -d --no-build api` (add `-f platform/compose.yaml --env-file .env` in platform mode).
3. Test, without printing secrets:
   ```sh
   docker compose exec api python -m app.cli mail-test --check      # connects, TLS, login; sends nothing
   docker compose exec api python -m app.cli mail-test --to <your inbox>
   ```
   The message must reach the inbox, not spam, with SPF, DKIM and DMARC passing (Gmail: "Show original").
4. Send yourself an invitation from Administration and sign in from the email: the acceptance item "Sign-in email arrives".

Spacemail delivered 10 to 15 minutes late in the HR agent's rehearsal. Sign-in links last 15 minutes here. If delivery is slow, see the transactional-relay option in the HR agent's `EMAIL.md`; it needs only new SMTP values.

## 3. Backups
| | |
|---|---|
| What | The `eqms` database (`pg_dump` custom format, with owners, grants and row-level security policies) and the `evidence-files` volume. Not `.env`: keep the secrets in your password manager. |
| Encryption | AES-256 with a key derived (PBKDF2, 600,000 iterations) from `/srv/zr/backups/.backup-password` (mode 600; the HR agent's backups use the same file). |
| Where | `/srv/zr/backups/eqms/` on the VM disk, with a SHA-256 file per backup. No disk snapshots (rule 3.2.6). |
| Retention | 3 days (`BACKUP_RETENTION_DAYS`, at most 7). Deleted data leaves every backup within 3 days. |
| Test | `test-restore.sh` restores the newest backup into `eqms_restore_test`, compares row counts and checks that row-level security came back and that every stored file key is in the archive. Since phase 10 it also runs `check-secrets` on the scratch copy and fails unless every encrypted value decrypts with the keys in `.env` (section 11). Then it drops the scratch database. |
| Hardening drill | Containers run with `no-new-privileges` and no Linux capabilities except Caddy's `NET_BIND_SERVICE` and the database entrypoint's five (security review O-4). After the first deploy, and after any change to the Compose security settings, run `backup.sh`, then `restore.sh <file> --yes` in a quiet hour, and check the stack comes back healthy with the same row counts. Proven locally on 2026-12-11. |

Set up (you, on the VM, once):
```sh
umask 077; mkdir -p /srv/zr/backups
[ -s /srv/zr/backups/.backup-password ] || openssl rand -base64 48 > /srv/zr/backups/.backup-password   # copy it to your password manager
sudo cp /srv/zr/agents/eqms/deploy/vm/systemd/eqms-*.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now eqms-backup.timer eqms-restore-test.timer eqms-monitor.timer eqms-reminders.timer
sudo systemctl start eqms-backup.service && sudo journalctl -u eqms-backup.service -n 3 --no-pager
sudo bash /srv/zr/agents/eqms/deploy/vm/backup/test-restore.sh
```
Expected: `backup ok: eqms-<stamp>.tar.enc (…); kept: 1`, then `PASS: eqms-<stamp>.tar.enc restores cleanly`.

Restore for real: `bash backup/restore.sh /srv/zr/backups/eqms/eqms-<stamp>.tar.enc`. It checks the checksum and asks you to type `RESTORE`. Then it stops web, api and worker, recreates the database, replaces the files and starts everything. Everything after the backup's time is lost. Target: back within 4 hours, at most 24 hours of data lost (NFR).

Copy off the VM (optional, off until you set it): set `BACKUP_GCS_BUCKET` in `.env` to a Cloud Storage bucket with a 3-day lifecycle rule, and each backup is also copied there (`backup.sh` fails if the copy fails; `monitor.sh` warns when the last copy is over a day old; deleting all backups also empties the bucket). Without it a lost VM loses every backup. The bucket is a paid resource (a few cents a month) and needs your approval (rule 3.2.7); set it up before real data. Steps and the full plan for each kind of failure: [docs/RECOVERY_PLAN.md](../../docs/RECOVERY_PLAN.md).

## 4. Deletion
- **A person**: Settings, then Privacy and data, then Delete my data. It takes effect at once; see `docs/features/settings.md`. Backups expire within 3 days.
- **A whole university** (you, on request):
  ```sh
  docker compose run --rm --no-deps -v eqms_evidence-files:/data/files migrate \
    python -m app.cli delete-university <slug> --confirm <slug>
  ```
  It deletes every row of that university and its files folder, and audits `universityDeleted` as a platform event.
- **"Delete now, backups included"**: after either of the above, run `bash backup/backup.sh --purge-all`. It deletes every backup and takes a fresh one without the data.
- Proof: `CURL_OPTS= bash scripts/deletion-check.sh`. It needs `NOTIFIER=outbox`, so run it before switching email to SMTP.
  - a throwaway synthetic user uploads a sample, then deletes their data
  - it checks rows, text, vectors, the file and the name are gone
  - it checks an old backup is dropped by the next run and a fresh backup holds nothing of them
  - it uses its own temporary backup folder, never `/srv/zr/backups`

## 5. Monitoring
`monitor/monitor.sh` runs every 5 minutes and writes one line per run to the journal: `journalctl -u eqms-monitor.service --since today`. It fails when:
- `https://<EQMS_HOST>/api/health` is not 200 with the database ok
- a container is not running, not healthy, was killed for lack of memory, or restarted since the last run
- the disk is over 85% full, or less than 10% of memory is available
- the last successful backup is more than 26 hours old
- a job has waited more than 15 minutes, or more than 5 jobs failed in the last hour

It emails `ALERT_EMAIL` when the set of failing checks changes: one alert when something breaks, one when it recovers. Thresholds: `MONITOR_*` variables at the top of the script. Test the alert path with `bash monitor/monitor.sh --test`.

It runs on the VM, so it cannot report the VM itself being down. For that, add a Cloud Monitoring uptime check on `https://<EQMS_HOST>/api/health` every 5 minutes, with an email alert policy. It is a new cloud service, so it needs your approval (rule 3.2.7); its free allowance covers one check (verify on the pricing page).

## 6. Logs
Containers use Docker's `json-file` driver, 10 MB × 3 files each. The app never logs document text, prompts, answers, quotes, email addresses or tokens. Postgres never logs statement text (`log_statement=none`, `log_min_error_statement=panic`) and never DETAIL lines with row values (`log_error_verbosity=terse`; on the shared platform Postgres too, section 1). Keep it that way: the AI assistant (phase 11) sends questions and answers through `pg_notify`, which is not stored but would appear in a statement log. `bash scripts/check-logs.sh` scans every container log for sample-document text, the planted identifiers, email addresses and sign-in tokens.

## 7. Releases and rollback (rule 3.6)
```sh
git tag v0.6.0 && git push origin v0.6.0       # on your workstation
bash scripts/release.sh v0.6.0                  # on the VM, from deploy/vm
```
`release.sh`:
- refuses a checkout with local changes
- stops if `.env` does not set `CADDY_BIND_ADDRESS` (standalone layout; `0.0.0.0` on the VM), as `rollback.sh` does
- takes a backup
- checks out the tag
- builds `eqms-{web,api,worker}:v0.6.0` from the newest base images with the distributions' security fixes, and (standalone layout) `eqms-caddy:local` and `eqms-db:local` the same way
- sets `EQMS_VERSION` in `.env`
- starts the stack (migrations run first) and waits until `monitor.sh` passes

Each release is recorded in `.release-history`, with the backup taken just before it. A release took 1 min 49 s on the workstation.

**Security fixes between releases.** A release is also how the operating-system fixes reach the VM: run one at least monthly, even without code changes (`release.sh` with a new tag), and scan the images with `docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy image --severity HIGH,CRITICAL --ignore-unfixed <image>`.

**PostgreSQL's operating system.** `images/db` is pinned to Debian 12 (`pg17-bookworm`). Moving to Debian 13 changes glibc's collation (2.36 to 2.41), so text indexes must be rebuilt: take a backup, change the tag, rebuild, then `docker compose exec db psql -U postgres -d eqms -c 'REINDEX DATABASE eqms' -c 'ALTER DATABASE eqms REFRESH COLLATION VERSION'` (and the same for `postgres` and `template1`). Never let it happen as a side effect of a rebuild.

**Before the first release with the phase 11 QA fixes.** Template and step names made only of spaces are now refused, but ones saved earlier stay. Check for them once on the VM (standalone layout; on the shared platform run the same `psql` in `zr-postgres` against the `eqms` database):
```sh
docker compose exec db psql -U postgres -d eqms -tAc "SELECT university_id, id, name FROM workflow_templates t WHERE name !~ '\S' OR EXISTS (SELECT 1 FROM jsonb_array_elements(t.steps) s WHERE s->>'name' !~ '\S')"
```
No output means nothing to do. For each row, an administrator of that university renames the template or step in Governance before the release.

**Migration 0023 on local stacks.** 0023 was changed before its first release. A local database that ran the earlier version needs a rebuild or the SQL in `docs/DATA_MODEL.md` ("Databases that ran an earlier 0023"). The VM is not affected.

`bash scripts/rollback.sh` starts the previous images again, which are still on the VM. If the release ran a migration, use `bash scripts/rollback.sh --restore`, which also restores the pre-release backup. Data written since the release is lost. The backup is kept only 3 days, so roll back within 3 days or not at all.

## 8. Acceptance (phase 6 exit test)
```sh
bash scripts/acceptance.sh                   # everything that is safe on a live stack
bash scripts/acceptance.sh --with-restore    # plus a real restore round trip (stops the app for about a minute)
```
It prints one table row per demo acceptance item. On the VM, Node and the browser checks are not installed, so two items are partly manual:
- **Verified quotes**: sign in, upload `samples/evidence/en-policy.pdf` and `ar-minutes.pdf`, accept the AI tags, choose Evaluate all criteria with AI on HEC, and check that every quote shows "Quote verified in the source".
- **Sign-in email**: with `NOTIFIER=smtp`, set `ACCEPTANCE_EMAIL=<your inbox>`. The script sends a test message; confirm it arrived, then sign in from a real invitation.

Workstation result, 2026-12-04, demo AI provider, outbox email, `--with-restore`: all seven items passed, in both layouts.

| Item | Evidence |
|---|---|
| HTTPS works and unknown hosts are refused | health 200 over HTTPS; an unknown host is dropped over HTTP (an empty 404 on the shared platform) and fails the TLS handshake over HTTPS |
| Synthetic documents are evaluated with verified quotes | `stack-ai-check`: two uploads analysed; every HEC criterion evaluated; every quote re-checked in the browser against its stored passage |
| 10 parallel AI requests handled | evaluation set: 30 calls with 10 in parallel, 0 errors |
| No out-of-memory stops | no container killed or restarted; API 70, web 62, worker 53, database 59, Caddy 21 MiB after the run |
| Sign-in email arrives | outbox locally: link emailed, used once, session works. SMTP is proven on the VM (section 2). |
| Restore and full deletion proven | test-restore PASS; `deletion-check.sh` and the deletion screen check passed; `restore.sh` replaced live data with the backup and the stack came back |
| No document text in logs | log scan: none of 18 patterns (sample text, identifiers, addresses, tokens) found |

Still to do on the VM: the same run with real SMTP and HTTPS on the real host name, and with Gemini once Vertex AI is set up (`docs/features/ai-evaluation.md`).

## 9. Pilot readiness and real data (phase 9)

The demo installation holds **synthetic data only**: keep `REAL_DATA_ALLOWED=false` in `.env`. The full gate,
the checklist and the owner steps are in `docs/pilot/README.md`; the approval form is
`docs/pilot/real-data-approval.md`.

- **Access end dates.** Administrators set them in the app. To end a whole university's access after a day:
  `docker compose run --rm --no-deps migrate python -m app.cli set-access-end <slug> --on YYYY-MM-DD` (`--none`
  removes it). Everyone there gets a reminder 7 days before, from `scripts/reminders.sh`.
- **Real data, only after every checklist item is done.** Set `REAL_DATA_ALLOWED=true` and restart. The API
  refuses to start unless the site is real: `ENVIRONMENT=production`, an https `PUBLIC_URL` that is not
  localhost, `NOTIFIER=smtp`, `DEV_SIGN_IN=false`, `SESSION_COOKIE_SECURE=true`, `LOG_LEVEL` not `DEBUG`. Its log
  names what is missing. Then record the signed approval with `approve-real-data` and check `pilot-status`.
- **Withdraw.** `revoke-real-data <slug> --reason "..."`. The banner returns at once. Then decide with the
  university whether to delete its data (section 4).
- **Security checks after each release.** `docs/security/security-review-2026-12.md`, "How to repeat this review".

## 10. Super Admin console and regulators (phase 10)
The console is at `${PUBLIC_URL}/platform`. It is for zircomium staff only and is separate from every university.
Details: `docs/features/regulators.md`.

- **Add a Super Admin.** Run on the server, in a terminal nobody else can see:
  `docker compose run --rm --no-deps migrate python -m app.cli add-platform-admin owner@zircomium.com "Owner Name"`.
  It prints the authenticator key and an `otpauth://` link once, to that terminal only. Add it to the person's
  authenticator app at once and clear the terminal; the key is not shown again. `--reset-code` gives an existing
  Super Admin a new key (lost phone); the old key stops working.
- **Sign in.** `/platform/sign-in`, then the emailed link, then the 6-digit code. A wrong code uses up the link.
- **Remove a Super Admin.** `UPDATE platform_admins SET status = 'suspended' WHERE email = '…'` as `eqms_owner`, then
  `UPDATE platform_sessions SET revoked_at = now() WHERE admin_id = …` to end open sessions.
- **Regulator catalogue.** `seed-demo` loads the 16 regulators of `api/app/seed/regulators.json`. Rule documents
  and framework versions are added in the console. A framework version can also be imported from the command
  line: `docker compose run --rm --no-deps -v "$PWD/fw.json:/tmp/fw.json:ro" migrate python -m app.cli
  import-framework /tmp/fw.json --regulator pk-hec`, then switched on per university in the console.
- **Plans and invoices** (COM-1, `docs/features/plans.md`). Change a university's plan and write invoices on its
  console page. Sending an invoice emails its University Admins and QA Directors, so check SMTP first
  (`mail-test`). Record payment with **Mark paid** when the money arrives; nothing is charged online. The plan can
  also be set from the server as `eqms_owner`: `UPDATE universities SET plan = 'pro' WHERE slug = '…'`.
- **Universities ask for changes by email** (info@zircomium.com). Make them in the console; the university sees
  each change in its audit log.

## 11. Encryption key for stored secrets, and single sign-on (phase 10)
SSO client secrets and Super Admin authenticator keys are stored encrypted (AES-256-GCM). The key is not in the
database or in backups. Details: `docs/features/sso.md`, Key management.

- **Create it before the first deploy of phase 10** (you, on the VM). The API and migrate will not start without it:
  ```sh
  cd /srv/zr/agents/eqms/deploy/vm
  grep -q '^SECRET_ENCRYPTION_KEY=.' .env || echo "SECRET_ENCRYPTION_KEY=$(openssl rand -base64 32)" | sudo tee -a .env >/dev/null
  sudo chmod 600 .env
  ```
  Copy the value into the password manager next to the backup password. Never paste it into chat, a ticket or a
  commit. On the first start, migrate encrypts the existing authenticator keys (`encrypt-secrets`); it prints
  counts only.
- **Check.** `docker compose run --rm --no-deps migrate python -m app.cli check-secrets` prints how many values
  there are and whether each decrypts (counts only). `test-restore.sh` does the same on every weekly restore test.
- **Rotate** (yearly, or when someone who knew the key leaves):
  1. In `.env`, set `SECRET_ENCRYPTION_KEY_PREVIOUS` to the current key and `SECRET_ENCRYPTION_KEY` to a new
     `openssl rand -base64 32`. Then `docker compose up -d --no-build api`.
  2. `docker compose run --rm --no-deps migrate python -m app.cli rotate-encryption-key`. This re-encrypts every
     value in one transaction, and the audit log records `encryptionKeyRotated` with counts.
  3. Keep the previous key in `.env` and the password manager for at least the backup retention period (3 days)
     plus a week, so a restore of an older backup still decrypts. Then remove `SECRET_ENCRYPTION_KEY_PREVIOUS` and
     restart api.
- **If the key is lost.**
  - No university data is lost.
  - Generate a new key. The Super Admin re-enters each university's SSO client secret in the console.
  - Each Super Admin gets a new authenticator key with `add-platform-admin … --reset-code`.
  - Until then SSO fails, and administrators still sign in by emailed link.
- **Restoring.** A backup decrypts only with the key in use when it was taken. If the restore test fails on
  `check-secrets`, put the matching previous key in `SECRET_ENCRYPTION_KEY_PREVIOUS`.
- **Single sign-on outbound traffic.** The API makes HTTPS calls (port 443) only to a configured university's
  identity provider. There is no new firewall rule: it uses the existing `egress` network. The calls refuse private
  and metadata addresses and redirects.
- **Secret reminders.** `reminders.sh` also runs `send-sso-secret-reminders`, which emails every active Super Admin
  30 and 7 days before a university's client secret ends. Renew it at the provider and enter the new one in the
  console.
- **Never on the VM:** `SSO_TEST_HOSTS`, `SSO_TEST_CA_FILE` and anything from `deploy/test/`. These are for the
  local Dex stand-in only. `check-test-services.sh` (run by `release.sh`) fails a release that references Dex.
- **Before a customer goes live:** with the customer's IT contact, set up their real provider in the console. Sign
  in once with a real staff account in Optional mode, and record it in the pilot checklist. Only then switch to
  Required, and only then can plans.md and the pricing page stop saying "coming".
