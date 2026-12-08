# Single sign-on (design, waiting for owner approval)

| | |
|---|---|
| Requirement IDs | AUTH-3 (P3), plans.md (`sso`, Enterprise only) |
| Phase | 10, slice 5 |
| Status | Design only. Nothing is built until the owner approves it and answers the decisions at the end |
| Owner roles | Super Admin sets it up per university in the console. University staff sign in with it. University Admins and QA Directors see its state, read-only |

## Purpose
Staff at an Enterprise university sign in with their university account (Microsoft Entra ID or Google Workspace)
instead of an emailed link. Invite-only stays: SSO proves who someone is; EQMS still decides whether they have
an account, and which role. Nothing else about sessions, roles, plans or data changes.

## Protocol: OIDC only, SAML later if a contract needs it
- **OIDC** (OpenID Connect, authorization code flow with PKCE and a client secret). Entra ID and Google Workspace
  both support it, as do Okta, Shibboleth IdP 4+ (with its OIDC plugin) and ADFS 2016+.
- **What SAML would add.** Universities whose only identity provider speaks SAML: older ADFS, Shibboleth without
  the OIDC plugin, and federations such as eduGAIN or the UK Access Management Federation.
- **What SAML would cost.**
  - XML signature checking is a well-known source of serious bugs (signature wrapping). It needs a native
    library (`xmlsec1` with `lxml`, or `python3-saml`), which makes the image bigger and widens the attack surface.
  - It also brings metadata exchange, certificate rollover per university, a second set of tests and a second
    local stand-in.
  - Estimate: about as much work again as OIDC, plus a separate security review.
- **Recommendation:** OIDC now. Add SAML only when a signed Enterprise customer cannot offer OIDC.

## User flows
1. **Setup (Super Admin, console only).** Platform, the university's page, a new **Single sign-on** panel.
   1. Choose a provider:
      - **Microsoft Entra ID:** directory (tenant) ID, client ID, client secret, secret end date.
      - **Google Workspace:** client ID, client secret, the Workspace domain.
      - **Other OIDC** (if approved, decision 2): an issuer URL, which must be `https` on a public address.
   2. Enter the allowed email domains (for example `uni.edu`). They must be domains the university's users have.
   3. The redirect URI to register at the provider is shown for copying: `https://<site>/api/v1/auth/sso/callback`.
   4. Save. Mode starts **Off**.
   5. Modes, set by the Super Admin only:
      - **Off.**
      - **Optional:** SSO and the emailed link both work.
      - **Required:** SSO for staff, see flow 4.
   6. **Required** can be set only after at least one person at that university has signed in by SSO in
      Optional mode. The panel shows the last successful SSO sign-in.
   7. Universities cannot change any of this. Administration, Users shows the mode, the provider and the domains,
      read-only, with "Ask zircomium at info@zircomium.com to change it".
2. **Sign in by SSO.**
   1. On `/sign-in` the person types their email. If its domain belongs to a university with SSO switched on,
      the page offers **Continue with Microsoft** (or Google).
   2. The answer depends only on the domain, never on whether the address has an invitation, so the form still
      reveals no accounts.
   3. EQMS sends the browser to the provider. The person signs in there and comes back to the callback.
   4. EQMS checks the answer (Backend, below) and finds the invited account:
      - first by the provider's stable subject ID once it is linked;
      - otherwise by email in that university only, and then links it.
   5. Then the usual checks run: not suspended, the person's and the university's access not ended, university
      active, plan includes `sso`. An `invited` account becomes `active`.
   6. The person lands on `/dashboard` with an ordinary EQMS session.
   7. No invitation, a domain that is not allowed, or any failed check: one generic page, "You cannot sign in
      with this account. Ask your administrator for an invitation". Nothing is created.
3. **No automatic accounts.** SSO never creates a user, a role or a university. Roles stay in EQMS. Removing
   someone in Entra or Google does not remove them in EQMS: an administrator suspends them as today.
4. **The emailed link when SSO is Required** (recommended, decision 4):
   - External Reviewers always use the emailed link. They are outsiders with no account at the university's
     provider.
   - Accounts with the Administer right (University Admin, QA Director) keep the emailed link as a break-glass
     route, so a broken provider cannot lock the university out.
   - Every other role gets "Your university signs in with Microsoft" instead of a link. The answer is decided by
     domain and role, and is the same as for an unknown address of that domain, so accounts are still not revealed.
5. **Lock-out protection, in layers.**
   1. Required needs a working SSO sign-in first (flow 1, step 6).
   2. Administrators keep the emailed link (flow 4).
   3. The Super Admin can set Optional or Off at any time from the console. The university asks by email.
   4. If the university leaves Enterprise, SSO stops at once and everyone falls back to the emailed link
      (`402 plan_required` on the SSO routes; the sign-in page stops offering it).
6. **Client secret expiry.** Entra secrets last at most 24 months.
   - The console shows the end date and a warning 30 days ahead.
   - Optionally an email to the Super Admins as well (decision 9).
   - After the end date SSO fails with a generic page and the emailed link still works for administrators.

## Backend (proposed)
- **Endpoints** (`api/app/routers/sso.py`, `platform.py`):
  - `GET /v1/auth/sso/discover?email=` (public, rate limited like `POST /v1/auth/link`):
    `{sso: null}` or `{sso: {provider, startUrl}}`, decided by domain only.
  - `GET /v1/auth/sso/start?university=<slug>` (public, rate limited):
    1. Creates a single-use login row: random `state`, `nonce` and PKCE verifier, stored as hashes, plus the
       verifier itself; 10 minutes.
    2. Sets a short-lived HttpOnly cookie `__Host-eqms_sso` binding the browser to that row. This stops login
       CSRF and session fixation.
    3. Answers 302 to the provider.
  - `GET /v1/auth/sso/callback?code=&state=` (public):
    1. Redeems the row once with an atomic update, as for sign-in links, and checks the cookie.
    2. Exchanges the code at the provider's token endpoint, server to server, `https` only, 10-second timeout.
    3. Validates the ID token (below), matches the account, opens a session exactly as `POST /v1/auth/verify`
       does, and answers 302 to `/dashboard`. Every failure answers 302 to the generic page.
  - Console (`/v1/platform/universities/{id}/sso`, Super Admin session and CSRF): `GET` without the secret,
    `PUT` the settings (secret write-only: blank keeps it), `PUT …/mode`, `DELETE`.
  - University side: `GET /v1/sso` (Administer right), read-only state.
- **ID token checks:**
  - Signature against the provider's published keys (JWKS), algorithms RS256 only (Entra and Google both use it).
    Keys are cached, fetched again once on an unknown key ID, and at most once a minute.
  - `iss`: exactly the configured issuer. For Entra this is the tenant-specific
    `https://login.microsoftonline.com/<tenant>/v2.0`, never `common`. `tid` must equal the tenant.
  - `aud` = client ID, `azp` if present.
  - `exp` and `iat` with 2 minutes of skew; `nonce` must match.
  - Google: `email_verified` true and `hd` = the Workspace domain.
  - The email (`email`, or for Entra `preferred_username`) must be in an allowed domain.
  - After the first sign-in the account is matched by subject (`sub`; for Entra `oid` within `tid`). The "nOAuth"
    attack, where a changed or unverified email claim takes over another account, therefore cannot move an
    existing link.
- **Discovery and SSRF.**
  - Provider endpoints come from the issuer's `/.well-known/openid-configuration`.
  - Entra and Google issuers are built by EQMS from the tenant or the fixed Google issuer, not typed in.
  - A generic issuer must be `https`, resolve to a public address, and its endpoints must stay on the issuer's
    host.
  - The API already has the `egress` network (SMTP).
- **Sessions, CSRF and audit.**
  - Same `user_sessions` rows, cookie, CSRF token, 60-minute idle and 12-hour absolute limits, and eligibility
    check on every request.
  - New column `user_sessions.method` (`link` or `sso`).
  - Signing out ends the EQMS session only, not the provider's (decision 6).
  - Audit:
    - `signedIn` gains `details.method`;
    - new university-side `ssoSignInRefused` with a reason code only (`no_invitation`, `domain`, `suspended`,
      `expired`, `token`), never the email or a claim;
    - new platform events `ssoConfigured`, `ssoSecretChanged`, `ssoModeChanged`, `ssoRemoved` (no secret, no
      client ID in details).
  - About 6 new audit actions.
- **Suspension and access expiry.** Unchanged and enforced the same way. SSO cannot get past them: the checks run
  at the callback and again on every request. A suspended person stays out even if the provider says yes.
- **Client secret storage (security review O-7).**
  - Encrypted with AES-256-GCM (`cryptography`). The key comes from a new environment value
    `SECRET_ENCRYPTION_KEY` (32 random bytes, base64, in `.env` like `PROXY_SECRET`).
  - The associated data is the university ID and the purpose, so a ciphertext cannot be copied to another row.
  - Stored as `v1:<nonce>:<ciphertext>` so the key can be rotated. Operator command `rotate-encryption-key`.
  - Never returned by any API, logged, put in the audit log or shown again. Only the end date shows.
  - The same key and code would encrypt `platform_admins.totp_secret`, closing O-7 in the same slice
    (decision 8).
  - The operator must keep the key off the VM, like the backup password. Losing it means re-entering the
    secrets and re-enrolling authenticators.
- **Data (migration 0014):**
  - `sso_configs`: one per university.
    - Columns: `provider`, `tenant`, `hosted_domain`, `issuer`, `client_id`, `client_secret_enc`,
      `secret_expires_on`, `allowed_domains`, `mode`, `last_success_at`, `updated_by_label`, `updated_at`.
    - Super Admin sessions write it (`platform_all`); university sessions read it without the secret
      (column grants).
  - `sso_logins`: the single-use state rows (`state_hash`, `browser_hash`, `nonce_hash`, `verifier`,
    `university_id`, `expires_at`, `used_at`). Only `eqms_auth` can reach it; old rows are purged.
  - `users.sso_subject`, unique per university, set on the first SSO sign-in.
  - `user_sessions.method`.
- **Plan.** `Feature.SSO` (exists in `core/plans.py`, Enterprise only) guards every SSO route and discovery.

## Testing without a real provider
- **API tests (no new container):**
  - An in-process fake provider: discovery, JWKS, token endpoint, served to the API through an injected `httpx`
    transport, with an RSA key generated per test.
  - Cases: happy path; invited becomes active; second sign-in by subject after an email change; no invitation;
    other university's address; domain not allowed; suspended; access ended; university suspended; plan without
    `sso`; wrong `iss`, `aud`, `tid`, `nonce`; expired token; bad signature; `alg: none` and HS256 refused;
    unknown `kid` refetch; state reused; state from another browser; Required mode refusing the link for staff
    but not for admins or reviewers; Required refused before a first success; secret never in any response, log
    line or audit row; tenant isolation of `sso_configs`.
- **Stack check (`stack-sso-check.mjs`), two options for the owner (decision 10):**
  - **(a) Our own stand-in.** A small fake OIDC provider in the API image (`python -m app.dev.fake_idp`) under a
    Compose profile `sso-dev`, served by Caddy at `idp.localhost` on local stacks only. No new image or
    dependency. The weakness: it checks our code against our own reading of the protocol.
  - **(b) Dex** (`ghcr.io/dexidp/dex`, a small OIDC provider, pinned by digest), same profile, local only, never
    on the VM. It is a real, independent OIDC implementation, so it catches mistakes (a). It is a new container,
    so rule 3.2.7 needs your approval.
  - Recommendation: (b) for the stack check, plus the in-process fake for the API tests.
- **Before the first customer:** one manual test against a real Entra test tenant (free) and a Google test domain
  (Cloud Identity Free, or a Workspace trial). They are new outside accounts, so they need the owner's approval
  too.

## New dependencies (rule 3.2.7: owner approval needed)
- `cryptography` (PyCA) in the API runtime: JWKS signature checks and AES-GCM. No PyJWT or Authlib: the token
  checks above are a few dozen lines on top of it.
- `httpx` moves from the dev group to the runtime (it is already locked).
- Dex only if option (b) is chosen. No new cloud service.

## Security review addendum (to add to `docs/security/security-review-2026-12.md` when built)
- **Threats checked:**
  - login CSRF and session fixation (state plus browser cookie);
  - code interception (PKCE);
  - token replay (nonce, single-use state);
  - forged or mixed-up tokens (signature, `iss`, `aud`, `tid`, algorithm allowlist);
  - account takeover by email claim (subject binding, verified domains);
  - open redirect (fixed redirect URI, fixed landing page);
  - SSRF through issuer URLs;
  - secret disclosure (encryption, write-only API, log redaction);
  - lock-out (break-glass link, Required gate, console override);
  - enumeration (domain-only answers);
  - rate limits on start and discovery.
- **Residual risks:**
  - No back-channel logout: an account removed at the provider keeps an EQMS session for up to 12 hours.
  - The domain list reveals that a domain uses EQMS.
  - The encryption key on the VM can decrypt everything if the VM is taken.
- **Probes added to `stack-api-probe.mjs`:** forged callback, reused state, missing cookie.

## Docs that would change
- `auth-and-roles.md`: SSO flows, the emailed link under Required, sessions and audit.
- `plans.md`: `sso` built.
- `regulators.md` or a console section: the SSO panel.
- `admin.md`: the read-only state.
- `platform.md`: migration 0014 and the new environment value.
- `docs/API_CONTRACT.md`: the endpoints above.
- `docs/DATA_MODEL.md`: the tables and columns above.
- `deploy/vm/OPERATIONS.md`: key generation, backup of the key, rotation.
- The security review: the addendum, and O-7 closed if decision 8 is yes.
- `docs/pilot/legal-questions.md`: the provider as a source of identity data.
- `1-requirements.md`, `4-phases.md`, `6-memory.md`.

## Owner decisions needed
1. **OIDC only now, SAML deferred** until a signed customer needs it. Recommended: yes.
2. **Providers:** Entra ID and Google Workspace only, or also "Other OIDC" with a typed issuer URL?
   Recommended: Entra and Google now; "Other" later on request (less SSRF surface, fewer cases to test).
3. **Discovery:** by email domain on the common `/sign-in` (reveals that a domain uses EQMS), or a per-university
   page `/sign-in/<slug>`? Recommended: by domain.
4. **Under Required, who keeps the emailed link:** External Reviewers (needed) and the Administer roles as
   break-glass. Recommended: both. The alternative, reviewers only, makes the console override the only way back
   in.
5. **Required needs a successful SSO sign-in first.** Recommended: yes.
6. **Sessions:** the same 60-minute idle and 12-hour limits for SSO, and sign-out ends only the EQMS session.
   Recommended: yes. A shorter limit for SSO is possible.
7. **New dependencies:** `cryptography` in the API runtime, and `httpx` moved to the runtime.
8. **Close O-7 in the same slice:** encrypt `platform_admins.totp_secret` with the same key. Recommended: yes.
9. **Secret-expiry warning:** console only, or also an email to the Super Admins 30 days ahead.
10. **Local stand-in:** (a) our own fake provider, no new container, or (b) Dex, a new local-only container.
    Recommended: (b).
11. **Unlinking a subject** (someone's provider account was re-created): Super Admin only, or the university's
    administrators from the user row as well. Recommended: university administrators, audited.
12. **Real-provider test:** may we create a free Entra test tenant and a Google test domain (Cloud Identity Free
    or a Workspace trial) before the first customer?
