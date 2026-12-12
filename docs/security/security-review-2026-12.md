# Security review, December 2026 (phase 9)

Internal review before any real data, for requirement 1.6. Done by the development team with automated checks
and a read of the configuration. It is **not** an independent penetration test: one is recommended before the
first real-data pilot (owner step, see "Open items").

- **Date:** 2026-12-05
- **Scope:** API (`api/`), worker (`worker/`), web (`frontend/`), deployment (`deploy/vm/`), git history.
- **Out of scope:** the Google Cloud project and VM hardening (operating system, firewall, service account
  rights); the shared zr-platform Caddy's `security` snippet; the SMTP provider.
- **Result:** no open high or critical findings. The 4 findings below are fixed. 6 items stay open, all
  low or medium, and are tracked under "Open items".

## How it was checked

| Area | Check | Result |
|---|---|---|
| Route access | `api/tests/test_route_security.py` reads the app's own route table (68 routes, 40 writes). It fails if a route works without a session, skips the principal (university and role), or writes without the CSRF token. Public routes are listed by name, each with its reason. | Pass. 8 public routes and 1 signed-in write without CSRF (`POST /v1/auth/csrf`, which only issues a new token). |
| Tenant isolation | Row-level security on every tenant table (phase 3 onward); a cross-university test in every feature's test file; phase 9 tests add the approvals table. The app role can read approvals but never write them. | Pass |
| Rights | Permission matrix (`app/core/permissions.py`), with a 403 test per feature for a role without the right. | Pass |
| Sessions | httpOnly cookie, `Secure` and the `__Host-` name in production, `SameSite=Lax`; idle and absolute timeouts; logout ends the session on the server; single-use sign-in links, rate limited per email and IP. | Pass |
| Time-limited access | Expired users lose open sessions on the next request, and no new link is sent to them (tests in `test_pilot.py`). | Pass |
| Uploads | 20 MB limit at Caddy and the API; type from the file's first bytes (`app/services/files.py`), not its name; stored outside the web root, served only through the API. | Pass |
| SQL | All queries are parameterised. One f-string (`cli.py`, `delete-university`) puts a table name from a constant list into the query, never input. | Pass |
| Logs | JSON logs hold method, path, status and timing only; no bodies, query strings or document text. | 1 finding, fixed (F-3) |
| Headers | Caddy: HSTS, nosniff, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy, no `Server`. Web: see F-2. | 1 finding, fixed (F-2) |
| Dependencies | `pnpm audit`; `pip-audit` in the API and worker images. | 1 finding, fixed (F-1). Now: 0 known vulnerabilities in all three. |
| Secrets | gitleaks over the full git history and the working tree. | 2 false positives in history (mock survey link tokens in old demo data). The working-tree hits are only in git-ignored files (`deploy/vm/.env`, `frontend/.next/`). |
| Containers | Each image runs as a non-root `eqms` user. Only Caddy publishes ports (80, 443). The API refuses requests without the proxy secret. | Pass |
| Real-data gate | `REAL_DATA_ALLOWED` stops the API at start-up unless the site is configured as a real site (production, https public URL, SMTP, no quick sign-in, secure cookies, no debug logs). | Pass (`test_pilot.py`) |

## Findings fixed in this review

| ID | Severity | Finding | Fix |
|---|---|---|---|
| F-1 | Medium | `shadcn` (a code-generator CLI) was a production dependency, which brought 30 advisories (1 critical: `cross-spawn`). It never reached the runtime image, because the web image ships only Next's standalone output. | Moved to devDependencies at 4.24; dev `cross-spawn` updated to 7.1.x. `pnpm audit`: 0. |
| F-2 | Medium | The web app sent no Content-Security-Policy, and it sent `X-Powered-By: Next.js`. Behind the shared platform Caddy, the other headers depended on that Caddy's snippet. | `next.config.mjs` sends CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`), nosniff, frame, referrer, permissions and opener policies on every response; `poweredByHeader: false`. `tests/e2e/security-headers.spec.ts` checks the headers and that a page loads without CSP violations. |
| F-3 | Low | The request log wrote the full path, and public survey paths carry the survey's link token. | `logged_path` writes `/v1/public/surveys/{token}`; tested in `test_route_security.py`. |
| F-4 | Low | External reviewers could keep access indefinitely. | Phase 9 access expiry: reviewers always have an end date (30 days by default, 90 at most), with a reminder 7 days before. |

## Open items

| ID | Severity | Item | Plan |
|---|---|---|---|
| O-1 | Medium | No independent penetration test yet. | **Owner:** commission one against the pilot installation before real data; record its reference in the approval (`securityReviewRef`). |
| O-2 | Low | ~~The CSP allows inline scripts (`'unsafe-inline'`).~~ **Closed 2026-12-11 (phase 11, slice 6):** nonce-based policy from `frontend/proxy.ts`; see the hardening addendum below. | Done. |
| O-3 | Low | Sign-in rate limits live in the API process's memory, so they reset on restart and do not cover more than one API instance. | Enough for one VM. Move them to Postgres if the API ever runs as more than one instance. |
| O-4 | Low | ~~Compose services do not set `no-new-privileges` or drop Linux capabilities.~~ **Closed 2026-12-11 (phase 11, slice 6):** every service, proven with a full restore drill; see the hardening addendum below. | Done. |
| O-5 | Low | The shared platform Caddy's `security` snippet is outside this repository. | The web app now sends its own headers (F-2). Check that the snippet sends HSTS. |
| O-6 | Info | Dev-only peer warnings (eslint 10 against older eslint plugins). | No security effect; update when the plugins support eslint 10. |

## Addendum: phase 10, Super Admin console (2026-12-06)

The console (REG-1) is the first part of the product that acts across universities. It was checked like this:

- **Separate identity.** Super Admins live in `platform_admins`, outside every university, reachable only by
  `eqms_auth`. Their session is a separate cookie (`__Host-eqms_platform`, HttpOnly, SameSite=Strict) with its own
  CSRF token. `test_route_security.py` fails if a console route lacks the console session and CSRF dependencies,
  or uses a university session; university sessions get 401 there (also checked on the stack).
- **Two factors.** An emailed single-use link plus an RFC 6238 code (checked against the RFC test vector). A wrong
  code uses up the link, so guessing costs a new email; a code cannot be replayed (`last_totp_step`); sign-in is
  rate-limited per IP and per address. The key is printed once, to the operator's terminal, and never logged.
- **Least privilege in the database.** Console requests run as `eqms_app` with `app.platform = 'on'`, not as an
  owner role. They can write the catalogue and allocation, insert only `name` and `slug` into `universities`, and
  change only `active` on `frameworks` and `criteria`. University sessions read only their allocated regulators'
  rows; a restrictive policy hides switched-off frameworks from every university session. The console API
  exposes no evidence, reviews or people.
- **Uploads.** Rule documents use the evidence upload path: PDF or DOCX checked by content, 20 MB, random keys.

| ID | Severity | Item | Plan |
|---|---|---|---|
| O-7 | Low | ~~Authenticator keys are stored unencrypted in `platform_admins.totp_secret`.~~ **Closed 2026-12-08 (phase 10, slice 5):** encrypted with AES-256-GCM, key in `.env`; see the single sign-on addendum below. | Done. |
| O-8 | Info | There is no console screen to add or remove Super Admins; the operator does it (OPERATIONS.md section 10). | Enough for one owner. |
| O-9 | Info | Plans (COM-1) are enforced in the API (`402`) and the worker, not only by hiding screens. A plan changes only through `set_university_plan()`, which refuses outside a Super Admin session; university sessions read only sent invoices. Invoices carry no card data: payment happens outside the app. | None needed. |

## Addendum: phase 10, single sign-on and encrypted secrets (2026-12-08)

Single sign-on (AUTH-3, `docs/features/sso.md`) is the first feature where the API calls out to a server chosen
by configuration, and where an outside party vouches for who someone is. It was checked like this:

- **State, nonce and PKCE.** Each sign-in has a single-use `sso_logins` row: hashed state, hashed nonce, a PKCE S256
  verifier kept on the server, and the hash of a 10-minute HttpOnly cookie (`__Host-eqms_sso`) that binds it to
  the browser that started it.
  - The callback claims the row in one atomic `UPDATE … RETURNING`, and the claim commits even when the attempt is
    refused. A state never works twice, and a callback URL is useless in another browser.
  - Tests: replay, expiry, wrong browser, missing cookie, PKCE enforced by the fake provider. Stack probes: forged,
    empty and oversized callbacks, and a forged cookie.
- **ID token checks** (`services/oidc.py`), every one tested with a token that fails only that check:
  - RS256 only (`none`, HS256 and a token signed by another key are refused), with the key from the JWKS URL
    frozen at setup;
  - the exact issuer;
  - audience, and `azp` when present or when there are several audiences;
  - `exp`, `nbf` and `iat` with 2 minutes of skew;
  - the nonce;
  - a subject;
  - Entra `tid`, and Google `hd`.

  An unknown `kid` refetches the keys at most once a minute (key rotation, tested).
- **Wrong issuers.** Entra's shared issuers (`common`, `organizations`, `consumers`) are refused when saving, in
  any form: as a tenant, or as a typed issuer on `login.microsoftonline.com`, or with those path segments. The
  tenant must be a GUID, and tokens must carry the same `tid`. Discovery must name exactly the configured issuer,
  and its endpoints must stay on permitted hosts.
- **Mismatched and unverified email ("nOAuth").**
  - A linked account is matched by subject only. An email claim never moves a link or signs in another account, and
    a mismatch is audited without addresses.
  - Linking by email happens only for this university's invited or active accounts in an allowed domain, and only
    when the provider marks the email verified: `email_verified`, or Entra's `xms_edov`. Otherwise it is refused
    with the reason `unverified`.
  - Tested, including an attacker's own provider account carrying an invited person's address, unverified. An
    account linked to another subject is refused.
- **SSRF** (`core/outbound.py`).
  - Outbound calls are `https` on port 443 only, with no user info, to the issuer's host and the frozen endpoint
    hosts only.
  - The connection layer resolves each host and connects only to an address that passed the check. Private,
    loopback, link-local (including `169.254.169.254`), CGNAT, multicast and reserved addresses are refused,
    including IPv4-mapped IPv6, so DNS rebinding cannot reach an internal address.
  - No redirects are followed; there is a 10-second limit and a 1 MB limit. Each is tested.
  - The test-only exception for the local Dex host works only on a `*.localhost` site with the outbox notifier.
    Real data is refused while it is set.
- **Secrets at rest.**
  - SSO client secrets and Super Admin authenticator keys are AES-256-GCM (`enc1:<key id>:<nonce>:<ciphertext>`),
    bound to their purpose and row. A moved ciphertext does not decrypt (tested).
  - The key is `SECRET_ENCRYPTION_KEY` in the root-owned `.env`, never in the database, logs or backups.
  - The client secret is write-only in the console API: never returned, and the `eqms_app` column grants exclude it.
  - Rotation (`rotate-encryption-key`) and the weekly restore test's `check-secrets` are tested; the restore test
    fails unless every value decrypts. **O-7 is closed.**
- **Enumeration.**
  - Discovery answers by email domain only.
  - Required mode always shows the break-glass link option, and `POST /auth/link` answers the same whatever the
    role.
  - The refusal page shows five reasons; everything about an account is `generic`.
- **Lock-out.**
  - Required can be set only after one successful sign-in.
  - University Admins, QA Directors and External Reviewers keep the emailed link.
  - The Super Admin can switch to Off at any time, and a plan without `sso` stops it at once (tested on the stack).
- **Sessions.** SSO sessions have the same idle limit (60 minutes), a shorter absolute limit (8 hours,
  `SSO_SESSION_MAX_HOURS`), and the same per-request suspension and expiry checks.
- **Test provider.** Dex runs only from `deploy/test/sso/compose.yaml` with profile `sso-test`.
  `check-test-services.sh` fails the backend tests and every release if Dex appears in a VM Compose, release or
  rollback file.
- **Supply chain.** `cryptography` 51.0.1, `httpx` 0.29.0 and `httpcore` 1.0.9 are pinned in `uv.lock`; pip-audit
  found no known vulnerabilities (2026-12-08).
- **Secret scan.** gitleaks (2026-12-08) reported 4 findings, all synthetic:
  - two are sample survey link tokens from the first import (file since removed);
  - two are the throwaway test encryption key in `api/tests/conftest.py`, which is now derived at run time.

  No real secret is in the history.
- **Route security.** `test_route_security.py` lists `discover`, `start` and `callback` as public with reasons. It
  fails if any other new route lacks its session, role or CSRF dependency.

| ID | Severity | Item | Plan |
|---|---|---|---|
| O-10 | Low | No provider logout signal: someone removed at the identity provider keeps EQMS access until their session ends (at most 8 hours). | Accepted by the owner (2026-12-08). Administrators suspend people in EQMS to end access at once; the admin screen says so. Revisit if a customer asks for back-channel logout. |
| O-11 | Info | A configured email domain reveals that the university uses EQMS (discovery answers by domain). | Accepted; it reveals nothing about any person. |
| O-12 | Info | Whoever controls the VM can read the encryption key in `.env`, as with every other secret there. | Same trust boundary as the database password; covered by IAP-only SSH. |
| O-13 | Medium | Single sign-on has been tested only against the Dex stand-in, not a real Microsoft Entra ID or Google tenant. | **Owner:** one supervised sign-in against the first customer's real provider before they go live (OPERATIONS.md section 11). Until then plans.md says "coming". |

## Addendum: phase 11, hardening (2026-12-11)

**Content-Security-Policy with nonces (O-2 closed).** `frontend/proxy.ts` runs for every page (not the API proxy,
Next's static files or files from `public/`) and makes a fresh random nonce per request. Pages get:

```
default-src 'self'; script-src 'self' 'nonce-<random>' 'strict-dynamic'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self';
form-action 'self'; frame-ancestors 'none'
```

- Next.js reads the nonce from the request's policy and puts it on its own scripts; the root layout passes it (`x-nonce`)
  to the theme script (`next-themes`). `'strict-dynamic'` lets those scripts load the app's chunks. An inline or
  injected script without the nonce does not run. Every page is rendered per request already (the layout reads the
  locale cookie), which nonces need.
- Styles keep `'unsafe-inline'`: components set `style` attributes, which nonces cannot cover. Style injection cannot
  run script; this is the residual risk, recorded as O-14 (Info).
- The API proxy and the health probe get `default-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';
  frame-ancestors 'none'` from `next.config.mjs`, since they never render.
- Tests: `frontend/tests/e2e/security-headers.spec.ts` checks the nonce changes per request, `script-src` has no
  `'unsafe-inline'`, every script in a page carries the nonce, and four pages load and hydrate with no CSP violation.
  Checked live through Caddy on the local stack.

**Container hardening (O-4 closed).** `deploy/vm/docker-compose.yml` gives every service (`caddy`, `web`, `api`,
`worker`, `migrate`, `db`) `security_opt: no-new-privileges:true` and `cap_drop: [ALL]`. Only two add anything back:

| Service | Added capabilities | Why |
|---|---|---|
| `caddy` | `NET_BIND_SERVICE` | binds ports 80 and 443 inside the container |
| `db` | `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID`, `SETUID` | the Postgres entrypoint prepares the data directory as root, then switches to the `postgres` user |

`web`, `api` and `worker` already run as the unprivileged `eqms` user and need none.

**Proof (2026-12-11, local stack).** Under these settings:
- `backup.sh` produced an encrypted backup, and `test-restore.sh` passed: 76 row-level security policies restored, no
  referenced file missing.
- `restore.sh --yes` replaced the live database and files from it. Row counts in eight tables were identical before
  and after, and every service came back healthy.
- Every stack check, the SSO check and the log scan pass.

The same drill must be repeated on the VM after the first deploy (OPERATIONS.md, Backups).

| ID | Severity | Item | Plan |
|---|---|---|---|
| O-14 | Info | Styles allow `'unsafe-inline'` (style attributes); nonces cannot cover them. | Accepted: CSS cannot run script, and script and object sources are locked down. Revisit if components stop using style attributes. |

## How to repeat this review

```sh
# API and worker: route-security and log tests are part of the normal backend suite
cd deploy/vm && bash scripts/test-backend.sh
# Web: dependencies and headers
cd frontend && pnpm audit && pnpm build && pnpm exec playwright test tests/e2e/security-headers.spec.ts
# Python dependencies (in the dev images; pip-audit runs in a throwaway venv)
docker run --rm -u 0 --entrypoint sh eqms-api-dev -c "python -m venv /tmp/a && /tmp/a/bin/pip install -q pip-audit && /opt/venv/bin/python -c 'import importlib.metadata as m;print(chr(10).join(d.metadata[\"Name\"]+\"==\"+d.version for d in m.distributions()))' > /tmp/r.txt && /tmp/a/bin/pip-audit -r /tmp/r.txt --no-deps"
# Secrets, history and working tree (findings redacted)
docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest git /repo --redact
```

## Addendum: phase 11 slices 9 to 10 (2026-12-12)

Scope: dashboard insights and AI digest, approval workflows, report builder, Moodle connector, attendance and the new early-warning flags, plus a sweep of every API route.

Checks run: all 227 API routes enumerated from the application; every route that needs a session has one and every signed-in write carries the CSRF check (the exceptions are the public survey and transparency pages, the sign-in flows and the Super Admin console, which uses its own session and CSRF check; all are rate limited). pip-audit over the API and worker packages, `pnpm audit --prod`, gitleaks over every changed and new file: clean. Full backend, worker, frontend and stack suites, SSO check and log scan: green.

| ID | Severity | Finding | Fix |
|---|---|---|---|
| F-15 | Medium | A University Admin could change the Moodle address without re-entering the token, so the stored token would be sent to the new host. | Fixed: a different host requires the token again; tested (`test_moodle.py`). |
| F-16 | Low | Workflow decisions were not serialised: two people deciding the same step at once could both pass. One person could also decide two steps of a chain when both were for their role. | Fixed: the run row is locked for decisions and cancelling; a person who decided one step cannot decide another (`409 already_decided`), and the screen and bell no longer offer it; tested. |
| F-17 | Low | Readable codes (findings, risks, policies, decisions, goals, workflows) were the highest number plus one without a lock, so simultaneous creation failed with a server error on the unique code. | Fixed: a per-university advisory lock around the code step (`services/sequence.py`); tested with four simultaneous starts. |
| F-18 | Info | A malformed Moodle answer (an out-of-range access time, non-finite grade bounds) could raise an unhandled error. | Fixed: both are treated as missing. |
| O-15 | Medium | The Moodle connector has been tested against a fake Moodle and, since 2026-12-13, a real Moodle 5.0.2 on the local stack (`stack-moodle-check.mjs`, all pass). A customer's site has not been connected. | **Owner:** connect the first customer's Moodle with a read-only token, supervised, before relying on it. |

Reviewed without findings: the XML import refuses DOCTYPE and entity declarations before the standard library parser (expat does not fetch external entities); Moodle calls use the outbound guard (https, port 443, the saved host only, global addresses, no redirects) with the token in the POST body; tokens are encrypted and never returned or logged; student numbers are keyed as for marks; report CSV goes through the formula-safe writer and is audited; the AI digest sends only codes and counts, and figures in its answer must appear in those facts.

## Addendum: Groq provider (2026-12-12)

| ID | Severity | Finding | Fix |
|---|---|---|---|
| O-16 | Medium | With `LLM_PROVIDER=groq`, extracted document text (identifiers already replaced) is sent to Groq in the US, outside the Gulf and Pakistan data plan. | **Owner:** synthetic data only on Groq until the DPA and legal review cover it; real customer data stays on Vertex AI in me-central1. |

Reviewed without findings: the key is read from `GROQ_API_KEY` in the git-ignored `.env` as a secret value, never logged or returned; calls go only to `https://api.groq.com` over TLS with certificate checks; the prompt fence and quote check are the same as for Gemini; `api-keys*.md` is git-ignored so handed-over key files cannot be committed.

## Addendum: attack testing and hardening (2026-12-12)

Scope: the whole running stack, attacked live (not only reviewed), plus container images and static analysis.

Checks run:
- `frontend/scripts/stack-security-check.mjs` (new, 830+ checks, reads the route table from the running API so new routes are covered without editing it): security headers and CORS; all 227 routes signed out; every write as the External Reviewer (no rights) with unknown ids, which must be refused before any lookup; university sessions on the console; ids harvested from one university's own answers replayed for reading and writing by the other, in both directions; CSRF (missing, another session's, cross-site form), cookie flags, tampered cookies, sign-out ending the session, mass assignment; SQL, template and script strings in every list's query string and in the report builder; stored script in a saved report name rendered in a real browser; 17 inside-the-network Moodle addresses (metadata, loopback, private, decimal, hex, short forms, a name that resolves to 127.0.0.1, userinfo tricks); forged Host and Forwarded headers in sign-in links; open redirects; API documentation and dotfiles not served; error bodies without internals; sign-in rate limiting.
- Worker parsers fed crafted files in the production image: an external entity pointing at `/etc/passwd`, billion laughs, and a 300 MB zip bomb in 292 KB.
- Trivy over all five images (HIGH and CRITICAL with a fix available); Semgrep (OWASP Top 10, Python, TypeScript, React, secrets, Dockerfile, Compose rules); OWASP ZAP baseline (38 URLs, 0 failures).
- Full backend (177), worker (69), frontend, all 13 stack checks, SSO check, log scan, every-button check: green after the changes below.

| ID | Severity | Finding | Fix |
|---|---|---|---|
| F-19 | Low | The AI digest could be requested by roles without the Edit right (External Reviewer, University Admin), spending model tokens, unlike the assistant. | Fixed: Edit right, as for the assistant; the button is hidden without it; tested (`test_insights.py`). |
| F-20 | Low | Unlinking another university's course from Moodle answered `204`. Nothing was deleted (RLS hid the course), but the answer did not say so. | Fixed: `404 course_not_found`, as for an unknown course; tested (`test_moodle.py`). |
| F-21 | Info | A Moodle address inside the network was refused by the outbound guard, but with `502`, which reads as a server fault. | Fixed: `422` with the reason (`address_not_allowed`, `url_not_https`, ...). |
| F-22 | Medium | The images carried known vulnerabilities with fixes available: glibc, OpenSSL and zstd in the API and worker; node-tar inside npm in the web image; BusyBox and OpenSSL in Caddy; glibc, PAM, util-linux and zlib in PostgreSQL. | Fixed: every Dockerfile applies the distribution's security updates at build; npm, npx, corepack and uv are removed from the runtime images; Caddy and PostgreSQL are built as thin `eqms-caddy` and `eqms-db` images that do the same; `release.sh` builds with `--pull`. Our three images now show 0 HIGH/CRITICAL with a fix. |
| F-23 | Medium | The plain `pgvector:pg17` tag moved from Debian 12 to Debian 13; a rebuild changed glibc's collation (2.36 to 2.41) under existing data, which can misorder text indexes. Found during this review. | Fixed: pinned to `pg17-bookworm`; the local database was reindexed; the planned way to move is in OPERATIONS.md section 7. |
| F-24 | Low | Containers had writable root filesystems and no process limit. | Fixed: read-only root filesystems for Caddy, web, API and worker (only named volumes and a small in-memory `/tmp`); `pids_limit: 256` everywhere. PostgreSQL keeps a writable root (its entrypoint prepares runtime folders) but stays capability-limited. |
| F-25 | Low | ZAP: no `worker-src` directive; no cross-origin isolation headers; files and 404s were served without a content security policy. | Fixed: `worker-src` and `manifest-src 'self'`; `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` and `Cross-Origin-Embedder-Policy`; a strict fallback policy from Caddy for anything the app sends without one. |
| F-26 | Low | Semgrep: the Python projects resolved newly published package versions immediately (supply-chain risk). | Fixed: `exclude-newer = "7 days"` for uv (pnpm already waits). No locked version changed. |
| O-17 | Low | Two libraries compiled into Caddy 2.11.9 (klauspost/compress, golang.org/x/net) and the Go runtime inside `gosu` in the PostgreSQL image have known issues that only a new upstream release can fix. | Accepted for now: zstd response compression is switched off (gzip only), Caddy's templates are not used, and `gosu` only drops root at container start with no network. **Owner:** rebuild monthly (OPERATIONS.md section 7) so the upstream fixes arrive. |

Reviewed without findings: no `dangerouslySetInnerHTML` or `eval` in the frontend; the quick sign-in needs a setting, a `*.localhost` address and the email outbox, and a production configuration refuses to start with it on; the governance action, workflow decision and workflow cancel routes are decided per record (owner, the step's role, the starter or the Administer right) and refuse others; sign-in links always use the configured address; the session cookie is `__Host-`, HttpOnly, Secure and SameSite=Lax, and is ended on the server at sign-out; `style-src 'unsafe-inline'` remains because the UI components set inline styles (styles cannot run script); the remaining Semgrep items are false positives (the test-only image stage, SQL built from constant table names, a migration default, the AI prompt fence).

What this does not replace: an independent penetration test by a qualified firm before real data (owner step, unchanged).
