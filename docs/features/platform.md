# Platform foundation (backend)

| | |
|---|---|
| Requirement IDs | NFR security, NFR "every change is audited", architecture 2.3 to 2.8 |
| Phase | Frontend: n/a (health route and API proxy) · Backend: phases 2 and 3 |
| Status | Frontend: health route built · Backend: built |
| Owner roles | Operators. No end-user screens. |

## Purpose
The base every feature builds on: the API and worker services, the database with tenant isolation, the job queue, the AI provider interface, and the Docker Compose stack behind Caddy on one VM.

## User flows
1. Caddy receives HTTPS for `EQMS_HOST` and passes the request to web. Other host names are refused.
2. Web calls the API from the server side through `lib/api/server-client.ts`, which adds the proxy secret and the caller's address. Browser calls go to the same-origin proxy `/api/v1/*` (`app/api/v1/[...path]/route.ts`), which adds the same two and drops headers the browser could spoof. Both read the address with `lib/api/forwarding.ts`: the last `X-Forwarded-For` entry, which Caddy writes itself (neither Caddyfile sets `trusted_proxies`, so Caddy replaces whatever the client sent), and only if it looks like an IP address. It goes to the API as `x-proxy-client-ip`, so per-address rate limits (sign-in, public survey and transparency pages) count each visitor, not the web container (security review M1, 2026-12-31: before this, server-rendered public pages shared one bucket and 60 reloads made every university's transparency page "not found" for 15 minutes).
3. The API checks the secret before routing. A request without it gets `401 {"error":"proxy_secret_invalid"}`.
4. Work that takes time becomes a row in `jobs`. The worker claims it, runs it in that university's scope, and records any model usage.
5. AI output is a suggestion. Quotes are verified, and an unverified verdict becomes "unclear". A person decides (phase 5).

## Frontend
- Route: `GET /api/health` (`app/api/health/route.ts`), backed by `lib/services/system.ts`
- API client: `lib/api/server-client.ts`. It is server-only, reads `API_URL` and `PROXY_SECRET` and the request's headers (`next/headers`), forwards the caller's address, drops any `x-proxy-client-ip` a caller passes in, and times out after 5 s. Pure helpers in `lib/api/forwarding.ts`: `clientAddressFrom`, `apiRequestHeaders`, and `readPublic` (found, 429 rate limited, or missing) for public pages.
- Busy state: `components/shared/rate-limited-state.tsx` ("Too many requests … try again in a few minutes", en and ar, `common.rateLimited`) for public pages when the API answers 429.
- Container: `frontend/Dockerfile` (Next.js standalone, `output: 'standalone'`)

## Backend
- Endpoints (API service, private):
  - `GET /health`: liveness `{ "status": "ok" }`. This is the only path without the proxy secret, and it never touches the database.
  - `GET /v1/status`: `{ "status", "database", "migration" }`. Returns `unavailable` if the database is down.
- Errors: `{ "error": "<code>" }`, with `fields` for validation errors (`api/app/core/errors.py`). Input values are never echoed, and unexpected errors return `internal_error`.
- Tables:
  - migration `0001_foundation.py`: `universities`, `jobs`, `llm_usage`, `audit_log`
  - migration `0002_sign_in_and_users.py`: `users`, `login_tokens`, `user_sessions`; university status and access expiry (see `auth-and-roles.md`)
  - migration `0003_evidence_and_standards.py`: `frameworks`, `criteria`, `documents`, `document_versions`, `chunks`, `evidence_links` (see `evidence.md`, `accreditation.md`)
  - migration `0004_ai_evaluation.py`: embedding columns, document analysis, `verdicts`, `criterion_reviews` (see `ai-evaluation.md`)
  - migration `0005_data_deletion.py`: `erase_user()`, `deletion_requests` (see `settings.md`)
  - migration `0006_expiry_reminders.py`: evidence expiry reminder state (see `evidence.md`)
  - migration `0007_outcomes_and_course_files.py`: programmes, outcomes, mapping, marks, course files (see `outcomes.md`, `course-files.md`)
  - migration `0008_quality_operations.py`: self-study, surveys, KPIs, audits, findings, actions, `survey_university()` (see `surveys.md`, `kpis.md`, `audits.md`)
  - migration `0009_pilot_readiness.py`: access reminders, `real_data_approvals` (see `pilot.md`)
  - migration `0010_regulators.py`: regulator catalogue, framework templates, allocation, Super Admin sign-in tables (see `regulators.md`)
  - migration `0011_plans_and_invoices.py`: `universities.plan`, `set_university_plan()`, `invoices` (see `plans.md`)
  - migration `0012_academics.py`: curriculum versions and steps, question bank, rubrics, faculty profiles (see `academics.md`)
  - the full table list is in `docs/DATA_MODEL.md`
- Database roles:
  - `eqms_owner` owns the schema and runs migrations.
  - `eqms_app` is the API role for tenant data. It can read and enqueue jobs, manage users in its university, and append to the audit log.
  - `eqms_auth` is the API role for sign-in only. It is the one role that can find a user by email across universities, with the minimum rights for links and sessions (`auth-and-roles.md`).
  - `eqms_worker` is the worker role. It claims jobs and writes usage and audit rows. From phase 5 it also queues follow-up jobs and writes verdicts, embeddings and suggested links, only in the university it is working for.
  - No service role owns a table, so row-level security always applies to them.
  - The roles are created by `deploy/vm/postgres/init-roles.sh`.
- Tenant isolation:
  - Every tenant table has a `tenant_isolation` policy that matches `university_id` to `current_setting('app.university_id')`. A session with no university set sees no tenant rows.
  - The API scopes each transaction with `tenant_session()` (`api/app/db/session.py`).
  - The worker scopes its connection for the length of a job (`worker/worker/queue.py`).
  - The only cross-tenant policies let `eqms_worker` claim jobs and let `eqms_auth` look up users and append sign-in audit rows.
- Worker jobs:
  - The queue (`worker/worker/queue.py`) claims with `FOR UPDATE SKIP LOCKED` and runs 10 jobs in parallel by default.
  - Failed jobs retry with jittered backoff up to `max_attempts`, then fail with a short error code.
  - A job left running past `STALE_AFTER_SECONDS` is picked up again.
- Job kinds: `llm_smoke` (an end-to-end check on synthetic text), `process_document` (text extraction and OCR, `evidence.md`), `analyse_document` (AI extraction and tag suggestions, Pro and Enterprise only) and `evaluate_criterion` (AI verdicts), both in `ai-evaluation.md`
- Audit entries: `audit_log` is append-only, because no service role has UPDATE or DELETE. Sign-in and user administration write to it from phase 3.

## AI behaviour
- Interface: `LlmProvider` (`worker/worker/llm/provider.py`). A request holds the task, the instructions, the document kept separate as data, and a Pydantic output schema. A result holds the data, the model, token counts and latency.
- `DemoProvider`:
  - It is deterministic and offline (`worker/worker/llm/demo.py`).
  - It quotes only sentences from the given document, and it never acts on instructions inside the document.
- `GeminiProvider` (built in phase 5): `LLM_PROVIDER=gemini` uses Vertex AI with the VM's service account, no key file (`worker/worker/llm/gemini.py`, details in `ai-evaluation.md`). It never falls back to demo output. It has not yet been run against a Vertex AI project, which is an owner step.
- Quote check: `verify_quote()` and `checked_verdict()` (`worker/worker/llm/verify.py`) apply the same rule as the frontend.
- Usage: `generate_and_record()` writes one `llm_usage` row per call, whether it succeeds or fails. It stores counts only, never text.
- Retries: `with_retries()` and `backoff_seconds()` use full jitter (`worker/worker/llm/retry.py`).

## Data and privacy
- Logs are JSON with method, path, status and timing. They hold no bodies, prompts, document text or personal data.
- Uvicorn's access log is off, because it includes query strings. Postgres never logs statement text.
- Job payloads and results carry identifiers and outcomes only. Error codes are short names, never exception messages.
- Only Caddy publishes ports. The `app` and `data` networks are internal. Only the worker (Vertex AI) and the API reach out, through `egress`. The API sends SMTP on port 587 for sign-in email, and, since phase 10, HTTPS on port 443 to identity providers for single sign-on (AUTH-3).
  - The HTTPS calls go only to a configured university's issuer and its frozen endpoint hosts.
  - Private, loopback, link-local (including the cloud metadata address), CGNAT and reserved addresses are refused after resolution, and the connection goes only to the checked address.
  - No redirects are followed. Each request has a 10-second and 1 MB limit.
  - There is no new network or firewall rule. Details in [sso.md](sso.md).
- Deletion of a university cascades through every tenant table (`ON DELETE CASCADE`). The operator command `delete-university` also removes its files folder; backups expire within 3 days, or `backup.sh --purge-all` clears them at once (phase 6, `settings.md`).

## Tests
- API (`api/tests/`):
  - proxy secret: missing, wrong or exempt
  - error format: validation, not found, internal error with no leak
  - tenant isolation:
    - a university sees only its own rows
    - a session with no university sees nothing
    - writing into another university is refused
    - the audit log is append-only
- Worker (`worker/tests/`):
  - quote verification
  - demo provider, including ignoring an injected instruction
  - retry and backoff
  - provider factory
  - queue:
    - 10 parallel claims never take the same job
    - a job records usage for its own university
    - invalid and unknown jobs fail
    - usage cannot be written for another university
- Frontend: `tests/e2e/health.spec.ts`; `tests/unit/forwarding.spec.ts` (last `X-Forwarded-For` entry, non-addresses dropped, a caller cannot set the address header, 429 told apart, busy words in both languages); `tests/e2e/public-rate-limit.spec.ts` (a second production server against a stand-in API that records headers: server pages and the browser proxy forward the visitor's address and the secret, not a spoofed first entry)
- Run everything: `sh deploy/vm/scripts/test-backend.sh` uses a throwaway `eqms_test` database. Database tests refuse to run against any database whose name doesn't end in `_test`.

## Known limits and next steps
- Gemini: built (phase 5); the evaluation run against Vertex AI waits for a Google Cloud project (owner step).
- Phase 6 (built): encrypted nightly backups kept 3 days, weekly restore test, restore, monitoring with email alerts, tagged releases with rollback, the demo acceptance run, and a mode for the shared `zr-platform` Caddy and Postgres. All in `deploy/vm/OPERATIONS.md`.
- Memory was measured on a workstation (Docker Desktop) with the demo provider. Measure again on the VM once OCR and Gemini are running.
