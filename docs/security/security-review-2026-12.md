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
| O-2 | Low | The CSP allows inline scripts (`'unsafe-inline'`), which the App Router and the theme script need without nonces. No page uses `dangerouslySetInnerHTML`, and React escapes output. | Follow-up: a nonce-based policy set in the Next proxy. |
| O-3 | Low | Sign-in rate limits live in the API process's memory, so they reset on restart and do not cover more than one API instance. | Enough for one VM. Move them to Postgres if the API ever runs as more than one instance. |
| O-4 | Low | Compose services do not set `no-new-privileges` or drop Linux capabilities. | Hardening when the VM deploy is next touched; test it with a full restore drill. |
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
| O-7 | Low | Authenticator keys are stored unencrypted in `platform_admins.totp_secret` (only `eqms_auth` can read the table; backups are encrypted). Someone with database and mailbox access could sign in. | Encrypt the column with a key from the environment when the console gets more than one Super Admin. |
| O-8 | Info | There is no console screen to add or remove Super Admins; the operator does it (OPERATIONS.md section 10). | Enough for one owner. |
| O-9 | Info | Plans (COM-1) are enforced in the API (`402`) and the worker, not only by hiding screens. A plan changes only through `set_university_plan()`, which refuses outside a Super Admin session; university sessions read only sent invoices. Invoices carry no card data: payment happens outside the app. | None needed. |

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
