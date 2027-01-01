# deploy/vm

The whole EQMS stack on one VM (architecture 2.3): Caddy, web, api, worker, PostgreSQL with pgvector, and a one-shot migrate service.

## Run

Deploying on a Google Cloud VM with Gemini, step by step: [docs/DEPLOY_GCP.md](../../docs/DEPLOY_GCP.md).

On a Windows workstation, `.\deploy\local\eqms.ps1 start` does all of this, seeds one account per role in each demo university and opens the browser: see [docs/LOCAL_TEST_GUIDE.md](../../docs/LOCAL_TEST_GUIDE.md). The steps below are the same by hand.

```sh
cd deploy/vm
cp .env.example .env        # then fill every secret: openssl rand -base64 36
chmod 600 .env              # on the VM: root-owned, mode 600 (2.8)
docker build --target runtime -t eqms-api:local ../../api
docker build --target runtime -t eqms-worker:local ../../worker
docker build -t eqms-web:local ../../frontend
docker build --pull -t eqms-caddy:local images/caddy
docker build --pull -t eqms-db:local images/db
docker compose up -d --no-build
```

`docker compose build` also works where Buildx bake can read the Dockerfiles. On this Windows workstation, bake asked for an extra filesystem permission, so the images are built with `docker build` instead.

On a workstation, keep `EQMS_HOST=eqms.localhost`. If 80 and 443 are taken, set `HTTP_PORT`/`HTTPS_PORT`, then open `https://eqms.localhost:<HTTPS_PORT>`. Caddy uses its internal certificate for `.localhost` names.

## Check

| Check | Command | Expected |
|---|---|---|
| Stack health | `curl -k https://eqms.localhost:8443/api/health` | `200 {"status":"ok","web":"ok","api":"ok","database":"ok"}` |
| Unknown host, HTTP | `curl -H "Host: other.example" http://127.0.0.1:8080/` | connection closed |
| Unknown host, HTTPS | `curl -k --resolve other.example:8443:127.0.0.1 https://other.example:8443/` | TLS handshake fails |
| Host and SNI differ | `curl -k --resolve eqms.localhost:8443:127.0.0.1 -H "Host: other" https://eqms.localhost:8443/` | 421 |
| API refuses calls without the secret | `docker compose exec web node -e "fetch('http://api:8000/v1/status').then(r=>console.log(r.status))"` | 401 |
| Queue, provider, usage | `docker compose run --rm --no-deps migrate python -m app.cli enqueue-smoke 10` | 10 jobs `done`, 10 `llm_usage` rows |
| Backend tests | `sh scripts/test-backend.sh` | lint, types and all tests pass, using a throwaway `eqms_test` database |
| Signed-out visit | `curl -k -o /dev/null -w '%{http_code} %{redirect_url}' https://eqms.localhost:8443/dashboard` | redirect to `/sign-in` (with `AUTH_REQUIRED=true`) |
| Real sign-in end to end | `cd ../../frontend && node scripts/stack-auth-check.mjs` | `stack check passed` (needs the users below) |
| Evidence processing (phase 4 exit test) | `cd ../../frontend && node scripts/stack-evidence-check.mjs` | a table of the six `samples/evidence` files, all `ready` with the right language and OCR flag, then `stack evidence check passed` |
| AI evaluation (phase 5 exit test) | `cd ../../frontend && node scripts/stack-ai-check.mjs` | AI suggestions and summaries for two uploads, every HEC criterion evaluated, every quote re-checked, a review saved and audited, usage table, then `stack AI check passed` |
| Evaluation set: accuracy, speed, cost | `docker compose exec worker python -m worker.evalset.run --provider demo --parallel 10` | markdown report (use `--provider gemini` once Vertex AI is set up, below) |
| Delete my data, end to end (phase 6) | `CURL_OPTS=-k BACKUP_PASSWORD_FILE=<key> bash scripts/deletion-check.sh` | rows, text, vectors, file and name gone; an old backup ages out; a fresh backup holds nothing of the user; `deletion check passed` |
| Delete my data, the screen | `cd ../../frontend && node scripts/stack-deletion-check.mjs` | `stack deletion check passed` |
| Outcomes and course files (phase 7) | `cd ../../frontend && node scripts/stack-outcomes-check.mjs` | a check programme imported, both sample mark files imported through the screen, every figure of `docs/evaluation/attainment-worked-example.md` shown, a refused file listed by line, mapping change, course file drafted, ticked, approved and locked, print page, Arabic, audit, Faculty cannot approve; the check programme deleted; `stack outcomes check passed` |
| Closing the loop (phase 8 exit test) | `cd ../../frontend && node scripts/stack-loop-check.mjs` | a check KPI misses its target; a finding is raised from it with root cause and action; done refused without evidence and with an unknown code, then done with an uploaded record; close refused (409 `effectiveness_not_shown`) until an on-target value; verified and closed; history and audit log checked; dashboard KPI card; a survey in three languages answered in Urdu at 360 px, results, closed; a self-study section blocked by a missing citation, then approved; Faculty cannot reopen; everything deleted; `stack loop check passed`. Each sign-in link counts toward the limit of 5 per address per 15 minutes: after several runs, `docker compose restart api` clears the in-memory counter on a local stack |
| Every screen, every role | `cd ../../frontend && node scripts/stack-crawl-check.mjs [--shots DIR]` | stack.qa, stack.admin and stack.faculty open all 13 screens in English and Arabic with no page or console errors, no API errors, no request loops; buttons match each role; a stale second tab follows a change of account; `all clean` |
| Real Moodle 5.0 | start it as in `deploy/test/moodle/compose.yaml`, then `cd ../../frontend && node scripts/stack-moodle-check.mjs` | connect, link (Faculty refused, one course per Moodle course), preview, sync (CSV marks kept), a sync on an approved file recorded as failed (`course_file_locked`) and disconnect pass; `stack moodle check passed` |
| Attacks on every route | `cd ../../frontend && node scripts/stack-security-check.mjs` | 800+ checks (headers, signed out, no rights, another university both ways, CSRF, session, injection, SSRF, host header, redirects, errors, rate limits with `Retry-After`, Caddy on 127.0.0.1 only, quick sign-in refused for a non-local caller, Faculty refused a Moodle link) all pass; `stack security check passed` |
| Hostile API requests | `cd ../../frontend && node scripts/stack-api-probe.mjs` | about 45 probes (signed out, forged cookie, CSRF, bad ids, disguised and oversized uploads, script in fields, role limits) all get the expected status, no 5xx; `all probes as expected` |
| Backup and restore test | `BACKUP_DIR=<dir> BACKUP_PASSWORD_FILE=<key> bash backup/backup.sh && bash backup/test-restore.sh` | `PASS: eqms-<stamp>.tar.enc restores cleanly` |
| Monitor | `MONITOR_CURL_OPTS=-k bash monitor/monitor.sh` | `monitor ok: health 200, 5 containers fine, …` |
| Demo acceptance (phase 6 exit test) | `CURL_OPTS=-k BACKUP_DIR=<dir> BACKUP_PASSWORD_FILE=<key> bash scripts/acceptance.sh --with-restore` | seven rows, all `PASS` (`OPERATIONS.md`, section 8) |

## Operations (phase 6)

Email, deletion, backups, monitoring, releases, the shared-platform layout and the acceptance run: [OPERATIONS.md](OPERATIONS.md). Locally, keep backups out of `/srv`: set `BACKUP_DIR` and `BACKUP_PASSWORD_FILE` to a folder of your own (create the key with `openssl rand -base64 48`).

## Users and sign-in (phase 3)

Nobody can sign in until someone has been invited. Create the first administrator from the command line. Later users are invited from Administration in the app.

```sh
docker compose run --rm --no-deps migrate python -m app.cli add-user admin@example.edu "First Admin" universityAdmin
```

Roles: `qaDirector`, `dean`, `programCoordinator`, `faculty`, `externalReviewer`, `universityAdmin`. `--university <slug>` picks the university (default `demo`). The command is audited as `userInvited` by `operator`.

Email delivery is set by `NOTIFIER`:
- `outbox` (default, for local use and the synthetic demo): nothing leaves the machine. Messages are appended to `/data/outbox/outbox.jsonl` in the `api-outbox` volume. To read the latest sign-in link: `docker compose exec api tail -1 /data/outbox/outbox.jsonl`. Treat the link like a password: it signs that person in.
- For local testing with no email at all, set `DEV_SIGN_IN=true` in `.env` and run `docker compose up -d --no-build`. The sign-in page then shows a quick sign-in button for each user. It has no effect unless `PUBLIC_URL` is `*.localhost`, `NOTIFIER=outbox` and `CADDY_BIND_ADDRESS` is `127.0.0.1` (the default; the API refuses to start with `DEV_SIGN_IN=true` on any other bind) (`docs/features/auth-and-roles.md`).
- `smtp`: set `SMTP_HOST`, `SMTP_PORT` (587, STARTTLS; port 25 is refused), `SMTP_USERNAME`, `SMTP_PASSWORD` and `MAIL_FROM`.

`REAL_DATA_ALLOWED` stays `false` on the demo: the workspace then shows "Synthetic data only" everywhere. Real data needs the steps in `docs/pilot/README.md` (OPERATIONS.md section 9).

`PUBLIC_URL` must be the address users open (for example `https://eqms.localhost:8443` locally), because the emailed link is built from it. `AUTH_REQUIRED=true` makes every app page need a session. Without it the sample workspace opens without signing in.

For a walkthrough of every role, `docker compose run --rm --no-deps migrate python -m app.cli seed-walkthrough` adds `<role>@<slug>.example.edu` for the six roles in each demo university, with scope (a college for the Dean, BSCS for the Coordinator, CS101 for Faculty), plus `qa2@<slug>` and `qa3@<slug>` (QA Directors: a curriculum version needs three approvers who are not its author, one step each), and prints the sample survey link. It refuses unless `PUBLIC_URL` is on `localhost` and real data is off, because the addresses are predictable. `stack-crawl-check.mjs --walkthrough` crawls every screen as each of them.

**Stack check accounts.** For the stack checks, add `stack.admin@example.edu` (`universityAdmin`), `stack.faculty@example.edu` (`faculty`) and `stack.qa@example.edu` (`qaDirector`) the same way, and for the academics check three more QA Directors, because the author of a curriculum version never approves it and each step needs a different person:

```sh
docker compose run --rm --no-deps migrate python -m app.cli add-user stack.approver1@example.edu "Stack Approver One" qaDirector
docker compose run --rm --no-deps migrate python -m app.cli add-user stack.approver2@example.edu "Stack Approver Two" qaDirector
docker compose run --rm --no-deps migrate python -m app.cli add-user stack.approver3@example.edu "Stack Approver Three" qaDirector
```

Existing database volumes created before phase 3 lack the `eqms_auth` role, because `init-roles.sh` runs only on first start. Create it once as the `postgres` superuser with the password from `EQMS_AUTH_PASSWORD` (`CREATE ROLE eqms_auth LOGIN PASSWORD '…' NOBYPASSRLS; GRANT CONNECT ON DATABASE eqms TO eqms_auth;`), then run migrations.

## Evidence files and frameworks (phase 4)

- Uploads are stored in the `evidence-files` volume at `/data/files`. The API writes it; the worker mounts it read-only. Nothing serves it over HTTP. It is backed up with the database (`OPERATIONS.md`).
- The worker image includes Tesseract with Arabic and English models. `OCR_CONCURRENCY` (default 2) caps parallel OCR processes, each using one core.
- `seed-demo` (run by `migrate`) loads the regulator catalogue (`api/app/seed/regulators.json`), imports the five sample frameworks as versions of their regulators, and creates the five demo universities (Pakistan, UK, US, UAE, Saudi Arabia), each allocated its regulators (phase 10). To import another framework version for a regulator: `docker compose run --rm --no-deps -v "$PWD/fw.json:/tmp/fw.json:ro" migrate python -m app.cli import-framework /tmp/fw.json --regulator pk-hec`. The format is in `docs/features/accreditation.md`. The Super Admin can also import it in the console (`/platform`, OPERATIONS.md section 10); universities cannot import.
- `seed-demo` also imports the sample programme (`api/app/seed/sample-program.json`, the same as `samples/outcomes/program.json`). To import another programme: `docker compose run --rm --no-deps -v "$PWD/program.json:/tmp/program.json:ro" migrate python -m app.cli import-program /tmp/program.json`. The format is in `docs/features/outcomes.md`. Administrators can also post it to `/api/v1/programs`.
- `seed-demo` also adds the phase 8 sample (`api/app/seed/sample-quality.json`): six KPIs with values, one open survey in English, Arabic and Urdu, and one planned audit. It is skipped once the demo university has any KPI.
- Synthetic test documents are in `samples/evidence/` (`samples/README.md`).

## AI evaluation (phase 5)

`LLM_PROVIDER=demo` (default) runs offline with a deterministic provider. `LLM_PROVIDER=gemini` calls Vertex AI. Pipeline and safety rules: `docs/features/ai-evaluation.md`.

Owner steps before `gemini` (rule 3.2.7: these create paid resources, so the owner does them):
1. Create the project (planned name `zircomium-demo`) and link the trial billing account.
2. Enable the Vertex AI API (`aiplatform.googleapis.com`).
3. Give the VM's service account `roles/aiplatform.user`. No key file and no AI Studio key (rule 3.2.3). On a developer machine, `gcloud auth application-default login` works the same way.
4. In Vertex AI, keep request-response logging off and turn data caching off for the project.
5. Set in `.env`: `LLM_PROVIDER=gemini`, `GCP_PROJECT_ID`, `GCP_LOCATION` (for example `me-central1`), `VERTEX_MODEL_EXTRACT`, `VERTEX_MODEL_EVALUATE`, `VERTEX_MODEL_EMBED` (768-dimension output), and optionally `LLM_PRICE_INPUT_PER_MTOK` / `LLM_PRICE_OUTPUT_PER_MTOK` for cost in the report. Then `docker compose up -d --no-build worker`.
6. Run the evaluation set with `--provider gemini --parallel 10 --out /tmp/report.md`, and check the Arabic rows separately (rule 3.5). Do this again on every model change.

Switching embedding models makes vectors again on demand. Old vectors are never compared with new ones.

## Memory (phase 2 exit test)

Measured on 2026-12-03 on a Windows workstation with Docker Desktop:
- the demo AI provider
- the web app warmed up with every route loaded three times
- 100 `llm_smoke` jobs at concurrency 10

Peak values come from each container's cgroup `memory.peak`.

| Container | Design limit | Steady | Peak |
|---|---|---|---|
| caddy | 128 MB | 18 MiB | 28 MiB |
| web | 384 MB | 62 MiB | 95 MiB |
| api | 512 MB | 62 MiB | 77 MiB |
| worker | 1 GB | 34 MiB | 40 MiB |
| db | 768 MB | 78 MiB | 178 MiB |
| Total | 2.8 GB | 254 MiB | 418 MiB |

Phase 4: with OCR running, the worker peaked at 196 MiB while processing 20 scans across 10 threads at `OCR_CONCURRENCY=2` (2026-12-03, workstation). Measure again on the e2-medium VM after phase 5, when real model calls are in.

Phase 5, demo provider: after the AI stack check (analysis, embeddings, 6 parallel evaluations), steady memory was caddy 21, web 62, api 73, worker 72, db 81 MiB (2026-12-03, workstation). Gemini calls are network-bound, so the worker should stay well under its 1 GiB limit. Confirm on the VM once Vertex AI is set up.

Phase 6, after the full acceptance run (`--with-restore`): API 70, web 62, worker 53, database 59, Caddy 21 MiB; no container OOM-killed or restarted (2026-12-04, workstation).

## Files

| File | Purpose |
|---|---|
| `docker-compose.yml` | Services, memory limits, networks: `edge` (caddy, web), `app` (internal: web and api), `data` (internal: api, worker, db) and `egress` (outbound only: worker to Vertex AI, api to SMTP 587) |
| `Caddyfile` | HTTPS for `EQMS_HOST`, security headers, 25 MB body limit, refuses other hosts |
| `postgres/init-roles.sh` | Creates `eqms_owner`, `eqms_app`, `eqms_auth` and `eqms_worker`, plus the pgvector extension, on first start |
| `.env.example` | Every setting. The real `.env` is never committed. |
| `scripts/test-backend.sh` | Runs api and worker checks, including database tests, against `eqms_test` |
| `lib.sh` | Shared by the operations scripts: standalone or platform layout (`EQMS_MODE`), reading `.env` safely |
| `backup/` | `backup.sh`, `restore.sh`, `test-restore.sh` (`common.sh` holds their settings) |
| `monitor/monitor.sh` | Health and resource probe with email alerts on change |
| `scripts/acceptance.sh`, `deletion-check.sh`, `check-logs.sh` | Demo acceptance, the deletion proof, the log scan |
| `scripts/release.sh`, `rollback.sh`, `reminders.sh` | Tagged releases, going back, daily evidence-expiry and access-end reminders |
| `systemd/` | Timers: backup 02:45, restore test Sunday 05:00, monitor every 5 minutes, reminders 07:00 |
| `platform/` | Shared-platform layout: `compose.yaml`, the Caddy site file `eqms.caddy`, `add-eqms-db.sh` |
| `OPERATIONS.md` | The operator's guide for all of the above |
