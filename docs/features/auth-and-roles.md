# Sign-in and roles

| | |
|---|---|
| Requirement IDs | AUTH-1, AUTH-2, AUTH-3 (single sign-on, see [sso.md](sso.md)), NFR security |
| Phase | Frontend: 1 and 3 · Backend: 3 · Role scoping: 11 |
| Status | Frontend: built · Backend: built |
| Owner roles | Everyone; roles are assigned by University Admin or QA Director |

## Purpose
Invite-only sign-in by emailed link, with role-based permissions inside one university. Nobody can see or change another university's data.

## User flows
1. **Request a link** (`/sign-in`):
   1. The user enters a work email. The address is validated in the browser.
   2. The page posts it to `POST /api/v1/auth/link`. The answer is always the same, whether or not the address has an invitation, so the form never reveals who has an account.
   3. A confirmation says the link works once and gives its lifetime (15 minutes, from the API).
   4. Too many attempts give "Too many attempts". If the API is down and sign-in is required, the page says sign-in is unavailable.
2. **Open the link** (`/sign-in/verify#token=…`):
   1. The token is in the URL fragment. Browsers never send a fragment to a server or in a Referer header, so the token stays out of every access log.
   2. The page removes the fragment from the address bar, then posts the token to `POST /api/v1/auth/verify`.
   3. On success the API sets the session cookie and the browser does a full page load of `/dashboard`.
   4. An invalid, expired or used link shows "This link cannot be used" with a link to request a new one.
3. **Signed in**: the top bar shows an account menu (name, email, role, university) with **Sign out**. It replaces the demo role switcher. Every screen uses the real role.
4. **Sign out** ends the session on the server, deletes the cookie, and returns to `/sign-in`.
5. **University sign-in (AUTH-3, phase 10)**:
   - Before sending a link, the form asks `POST /api/v1/auth/sso/discover` whether the email's domain belongs to a
     university with single sign-on switched on. The answer depends on the domain only.
   - If it does, the form offers **Continue with your university sign-in**, plus an emailed link:
     - in Optional mode, **Email me a link instead**;
     - in Required mode, **Administrators and external reviewers: email me a link**.
   - Under Required, the API sends a link only to those roles, with the same answer for everyone.
   - A refused university sign-in lands on `/sign-in/sso-refused`.
   - Full detail in [sso.md](sso.md).
6. **Demo mode** (no API, `AUTH_REQUIRED` not `true`, as in Playwright): app pages open without a session. The demo role switcher decides the role, and the sign-in page offers "Open the demo workspace".

## Roles and rights (`frontend/lib/permissions.ts`, mirrored in `api/app/core/permissions.py`)
| Role | Edit records | Approve | Review AI verdicts | Administer |
|---|---|---|---|---|
| QA Director | yes | yes | yes | yes |
| Dean | yes | yes | yes | no |
| Program Coordinator | yes | no | yes | no |
| Faculty | yes | no | no | no |
| External Reviewer | no | no | no | no |
| University Admin | no | no | no | yes |

The API enforces these rights itself. The frontend checks only decide what to show.

## Who sees what (role scoping, AUTH-2, requirement 1.3, phase 11)

Rights say *what* a person may do; scope says *where*. The API checks both (`api/app/services/scope.py`). The administrator sets scope on **Administration → Users → Scope** (Deans: a college; Programme Coordinators: programmes), puts programmes in colleges on **Administration → Colleges**, and links courses to instructors on **Outcomes → Instructors**.

| Role | Programmes, courses, curriculum, questions, rubrics, early warnings, course files | Evidence | Audits, findings, actions | KPIs, surveys, self-study, governance |
|---|---|---|---|---|
| QA Director, University Admin | whole university | whole university | whole university | whole university |
| External Reviewer | whole university, read-only | read-only | read-only | read-only |
| Dean | the programmes of their college (and their courses) | reads all; changes university-wide records, their own uploads, and records of their college's programmes | changes audits of their college's programmes and university-wide ones | whole university, as before |
| Programme Coordinator | their programmes (and their courses) | as Dean, for their programmes | as Dean, for their programmes | whole university, as before |
| Faculty | the courses they teach; programme pages of the programmes they teach in, read-only | as Dean, for the programmes they teach in | university-wide audits only | whole university, as before |

- **Out of scope is `404 not_found`**: a same-university person outside the scope is answered as if the record did not exist. A missing right stays `403 forbidden`. Lists leave out what is out of scope. One rule everywhere, tested route by route in `api/tests/test_scoping.py`.
- **No programme, no scope**: a record without a programme (an evidence record filed university-wide, an audit without a programme, a KPI or survey finding) stays open to everyone with the right, as before phase 11. Evidence is on every plan, and Basic has no programmes, so uploading is never scoped; a programme can be chosen only among those the person sees.
- **Empty scope sees nothing**: a Dean without a college, or a Coordinator without programmes, sees no programmes until the administrator sets their scope. Faculty see only courses where they are the linked instructor.
- **Programme import** stays with administrators. **Assigning an instructor** needs the Review right and the course in scope; the instructor must hold a teaching role (Faculty, Programme Coordinator, Dean, QA Director).
- The quality loop (audits, findings, actions), KPIs, surveys, self-study and governance are **read** university-wide: they are the university's shared quality record. Only changes to a programme's audit trail are scoped.
- Tenant isolation is unchanged: scope works inside row-level security, never instead of it.

**Super Admin (phase 10).** The zircomium platform owner is not one of these roles and belongs to no university. Super Admins sign in at `/platform/sign-in` with an emailed link plus a code from an authenticator app (RFC 6238), get their own session cookie (`__Host-eqms_platform`) and see only the console: regulators, universities and allocation. They cannot open a university's evidence, reviews or people, and a university session cannot reach the console. Details in [regulators.md](regulators.md).

## Frontend
- Routes: `app/sign-in/page.tsx`, `app/sign-in/verify/page.tsx`, `app/sign-in/sso-refused/page.tsx`
- Components: `features/auth/components/sign-in-form.tsx`, `features/auth/components/verify-link.tsx`, `components/layout/user-menu.tsx`, `components/layout/role-select.tsx` (demo only)
- Session: `lib/services/session.ts`:
  - `getSession()` forwards the cookie to `GET /v1/auth/me` from the server.
  - `isAuthRequired()` reads `AUTH_REQUIRED`.
- `app/(app)/layout.tsx`:
  - redirects to `/sign-in` when there is no session and sign-in is required
  - passes the session to `features/auth/session-context.tsx`
- Other tabs: the session cookie is shared by every tab. When a tab regains focus, or an API call returns 401 or 403 (`SESSION_CHECK_EVENT` from `lib/api/browser-client.ts`), `SessionProvider` asks `GET /v1/auth/me` who is signed in. No one: the tab goes to `/sign-in`. Someone else, or the same person with a new role: the tab reloads. Without this, a tab left on the QA Director's screens kept showing review buttons after another tab signed in as Faculty, and every click failed with 403.
- Permissions: `lib/hooks/use-permissions.ts`. The session role wins; the demo role applies only without a session.
- Browser calls: `lib/api/browser-client.ts` goes through the same-origin proxy `app/api/v1/[...path]/route.ts`.
  - The proxy adds the proxy secret and the client IP, and drops headers a browser could spoof.
  - The CSRF token is kept in memory only, sent as `X-CSRF-Token` on writes, and refreshed once on `csrf_invalid`.
- i18n: `lib/i18n/{en,ar}/auth.ts`, `shell.ts` (account menu)

## Backend
- **Endpoints** (`api/app/routers/auth.py`): see `docs/API_CONTRACT.md`.
  - `POST /v1/auth/link`
  - `POST /v1/auth/verify`
  - `GET /v1/auth/me`
  - `POST /v1/auth/csrf`
  - `POST /v1/auth/logout`
- **Links** (`services/auth.py`):
  - 32 random bytes, stored only as a SHA-256 hash.
  - Expire after `LOGIN_LINK_MINUTES` (15).
  - Redeemed by one atomic `UPDATE … WHERE used_at IS NULL AND expires_at > now RETURNING`, so a link works exactly once even under concurrent clicks.
  - The first sign-in turns an `invited` user `active`.
- **Sessions**:
  - Server-side rows in `user_sessions`, holding only hashes.
  - Cookie: `__Host-eqms_session`, or `eqms_session` when `SESSION_COOKIE_SECURE=false`. It is HttpOnly, SameSite=Lax and Secure.
  - Idle timeout 60 minutes. Absolute limit: 12 hours for link sessions, and 8 hours for single sign-on sessions
    (`SSO_SESSION_MAX_HOURS`). `user_sessions.method` records which.
  - Every request re-checks eligibility: the user is not suspended, the user's and the university's access has not expired, and the university is active. Suspending a user ends their access on their next request.
- **CSRF**: a per-session token, stored as a hash. Every state-changing request must send it in `X-CSRF-Token`.
- **Rate limits** (`core/ratelimit.py`):
  - 20 link requests per IP and 5 per address per 15 minutes.
  - The client IP comes from the proxy header `x-proxy-client-ip`, which only web can set.
- **Email** (`adapters/notifier.py`, `adapters/smtp.py`, `services/emails.py`):
  - Messages are bilingual (English and Arabic) and HTML-escaped.
  - `NOTIFIER=outbox` writes to `/data/outbox/outbox.jsonl` (dev and demo). `NOTIFIER=smtp` sends over port 587 with STARTTLS; port 25 is refused.
- **Database roles**: sign-in runs as `eqms_auth`, which is the only role that can look up a user by email across universities. Its rights are the minimum:
  - read `universities`
  - read and update `users`
  - read the single sign-on tables (`sso_configs`, `sso_domains`) and write `sso_logins` (phase 10)
  - write `login_tokens` and `user_sessions`
  - insert-only on `audit_log`

  All other API work runs as `eqms_app` under row-level security.
- **Role scoping** (phase 11): `services/scope.py` (the rule and the who-sees-what table in its docstring), `services/scoping.py` and `routers/scoping.py` (colleges, a person's scope, instructors, `GET /v1/me/scope`). Migration 0016 adds `colleges`, `user_programs` and the optional columns `users.college_id`, `programs.college_id`, `courses.instructor_id`, `documents.program_id`, `quality_audits.program_id`. Audit actions `collegeCreated`, `collegeUpdated`, `collegeDeleted`, `programCollegeChanged`, `scopeChanged`, `instructorAssigned`.
- **Audit**: `signedIn` (with `details.method`: `link` or `sso`) and `signedOut` (`services/audit.py`). Single
  sign-on adds its own actions; see [sso.md](sso.md).
- **Operator CLI**: `python -m app.cli add-user EMAIL NAME ROLE [--university demo]` creates the first administrator. It is audited as `userInvited` by `operator`.

- **Quick sign-in for local testing** (`DEV_SIGN_IN=true` in `deploy/vm/.env`): the sign-in page lists every user who can sign in, with one button each. `GET/POST /v1/auth/dev-sign-in` issues and redeems a sign-in link straight away, so the session, the activation of invited users and the `signedIn` audit entry are the real ones. The API serves it only when the flag is on, `PUBLIC_URL` is `localhost` or `*.localhost`, `NOTIFIER=outbox` and Caddy is bound to a loopback address (`CADDY_BIND_ADDRESS`, default `127.0.0.1`); it refuses to start with `DEV_SIGN_IN=true` on any other bind. Otherwise it answers 404 and the page shows nothing, so it cannot switch on for a real site (tests: `test_auth_units.py`, `test_auth_flow.py`). Set it back to `false`, or remove it, to test the emailed link.

## Data and privacy
- Held per user: email, name, role, program, status, access expiry, last sign-in.
- Logs contain a short hash of the email (`email_ref`), never the address, a token or a cookie.
- Link and session tokens are stored only as hashes.
- Deleting a user cascades to their links and sessions.

## Tests
- Backend (`api/tests/`):
  - `test_auth_flow.py` (9 tests): the same answer for unknown and known addresses, single use and activation, expiry, suspended users, idle and absolute timeouts, logout needs CSRF, CSRF refresh, per-address rate limit, expired university access.
  - `test_auth_units.py` (7 tests): email normalising, hashed tokens, sliding rate limiter, rights match the frontend matrix, `__Host-` cookie, SMTP refuses port 25, escaped bilingual email.
  - `test_users_isolation.py` (7 tests): another university's users and audit entries are invisible and cannot be changed; non-admins get 403; suspension ends open sessions at once.
  - `test_tenant_isolation.py`
  - Run with `deploy/vm/scripts/test-backend.sh` against a throwaway `eqms_test` database.
- End to end (`frontend/tests/e2e/auth-settings-admin.spec.ts`):
  - link request and expiry, rate limit
  - verify success (fragment cleared), invalid link, missing token
  - demo fallback
- Stack check: `frontend/scripts/stack-auth-check.mjs` runs against the running stack:
  - signed-out redirect, real emailed link (read from the outbox), single use
  - live admin writes, audit, sign out
  - faculty gets 403
- Role scoping: `test_scoping.py` (every scoped route refuses a same-university person outside the scope with 404, Deans by college, Coordinators by programme, Faculty by course, instructors, colleges, tenant isolation); `test_route_security.py` fails when a route in a scoped area neither checks scope nor is listed with its reason; `tests/unit/scoping.spec.ts`; `stack-outcomes-check.mjs` (colleges tab, instructor picker, faculty see only their course).
- Single sign-on: `test_sso.py` and `stack-sso-check.mjs` (against the Dex stand-in); see [sso.md](sso.md).
- Stack crawl: `frontend/scripts/stack-crawl-check.mjs` signs in as three roles and opens every screen in both languages; it also checks the stale-tab behaviour above.
- API probe: `frontend/scripts/stack-api-probe.mjs` (signed-out calls, forged cookies, CSRF, role limits).

## Known limits and next steps
- Single sign-on has no provider logout signal: someone removed at the provider keeps access until their session ends (at most 8 hours). Suspending them in EQMS ends it at once.
- The rate limiter is in memory, so it resets when the API restarts (security review O-3). That is fine for one API process. Move it to Postgres or Redis before running several.
- Time-limited access is set in Administration since phase 9 (External Reviewers always have an end date; reminders 7 days before). See [pilot.md](pilot.md).
- Fixed in phase 11: expired `login_tokens` and `user_sessions` (and the Super Admin ones) are purged daily, a day after they end (`python -m app.cli purge-sign-ins`, in `scripts/reminders.sh`).

## QA and security review fixes (phase 11, migration 0023)
- Quick sign-in: the real protection is the loopback bind. `docker-compose.yml` defaults `CADDY_BIND_ADDRESS` to `127.0.0.1` (the VM sets `0.0.0.0` in its `.env`; `release.sh` and `rollback.sh` stop if it is unset), `deploy/local/eqms.ps1` writes it into `.env`, and the API turns quick sign-in off and refuses to start with `DEV_SIGN_IN=true` on any other bind. As defence in depth only, the caller Caddy saw must be loopback or a Docker bridge gateway (172.16/12; Docker Desktop delivers a 127.0.0.1-published port from the network gateway, e.g. 172.27.0.1); home and office ranges (10/8, 192.168/16) and anything else get 404. Docker Desktop delivers LAN connections from the same gateway, so this check alone cannot tell this computer from the LAN.
- Every 429 carries `Retry-After` (seconds, the limit's window).
- Inviting checks whether the email exists (in any university, through the sign-in role) before inserting, so the address never appears in a database error; the answer stays `409 email_unavailable`.
- Logs: the API's database engines use `hide_parameters`; uvicorn's loggers go through the JSON handler, which drops tracebacks and exception text (type name only, `error_type`); the API (in its lifespan) and the worker replace asyncio's exception handler with one that logs the type name only. Postgres runs with `log_error_verbosity=terse` (no DETAIL lines with row values).
- Tests: `api/tests/test_review_fixes.py` (dev sign-in caller, Retry-After, logs, hidden parameters), `worker/tests/test_logging.py`.
