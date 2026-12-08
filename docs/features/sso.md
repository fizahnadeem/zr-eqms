# Single sign-on (design approved in principle, not built)

| | |
|---|---|
| Requirement IDs | AUTH-3 (P3), plans.md (`sso`, Enterprise only) |
| Phase | 10, slice 5 |
| Status | Design approved in principle by the owner (2026-12-08). Nothing is built until the owner approves the remaining defaults at the end |
| Owner roles | The Super Admin sets it up per university in the console. University staff sign in with it. University Admins and QA Directors see its state, read-only |

## Purpose
Staff at an Enterprise university sign in with their university account instead of an emailed link.

Invite-only stays. SSO proves who someone is. EQMS still decides whether they have an account, and which role.

Nothing else about sessions, roles, plans or data changes.

## Decisions taken (owner, 2026-12-08)
- **OIDC only.** SAML is deferred until a signed customer cannot offer OIDC.
  - SAML would add older ADFS, Shibboleth without OIDC, and federations such as eduGAIN.
  - It would cost a native XML signature library known for signature-wrapping bugs, certificate rollover per
    university, and about as much work again.
- **Generic OIDC with strict issuer matching and discovery.**
  - Documented and tested for Microsoft Entra ID and Google only.
  - For Entra, only the exact tenant issuer `https://login.microsoftonline.com/<tenant>/v2.0` is accepted.
    `common`, `organizations` and `consumers` are refused when saving and when checking tokens.
- **Setup:** by the Super Admin in the console only, per university. Universities cannot configure it.
- **Plan:** Enterprise only.
- **Accounts:** invite-only stays, roles stay in EQMS, and no accounts are created automatically. After the first
  sign-in, an account is matched by the provider's stable ID.
- **Modes:** Off, Optional, Required.
- **Where SSO starts:** the email field on the shared `/sign-in` page.
  - If the domain is configured, the page offers **Continue with your university sign-in**.
  - Otherwise it sends the emailed link as today.
  - Nothing reveals whether an address is invited; the only thing shown is that the domain is configured.
- **Required mode:**
  - External Reviewers keep the emailed link: they have no university account.
  - University Admin and QA Director keep it as break-glass.
  - Everyone else must use SSO.
  - The Super Admin can switch SSO off at any time.
- **Test provider:** Dex, a test-only container in a separate Compose profile and file. It is never in the VM's
  Compose files and never deployed.
- **Real Entra and Google tests:** not now. Before a customer goes live, test once against that customer's real
  provider. Until then, plans.md and the pricing page say SSO is "coming" and name no provider.
- **Dependencies:** `cryptography` added to the API, and `httpx` moved from test-only to the running API. Both are
  pinned. pip-audit and the security checks are run after adding them.

## User flows
1. **Setup (Super Admin, console).** Platform, then the university's page, then a new **Single sign-on** panel.
   1. **Provider.** For Microsoft Entra ID: the directory (tenant) ID, from which EQMS builds the issuer. For
      Google: the Workspace domain; the issuer is fixed (`https://accounts.google.com`).
      The design is generic OIDC, but only these two are offered in the console until a customer needs another.
   2. **Client.** The client ID, the client secret and the secret's end date.
   3. **Allowed email domains** (for example `uni.edu`). An email domain can belong to only one university.
   4. **Save.** EQMS fetches the issuer's discovery document. It checks that the `issuer` in it matches exactly
      and that every endpoint is `https` on a permitted host (see Network). It shows the endpoint hosts it will
      use, and freezes them with the configuration.
   5. **Redirect URI.** Shown for copying, to register at the provider:
      `https://<site>/api/v1/auth/sso/callback`.
   6. **Mode.** Starts **Off**.
      - **Optional:** SSO and the emailed link both work.
      - **Required:** see flow 3.
      - Required can be set only after one successful SSO sign-in at that university (default A).
2. **Sign in.**
   1. The person types their email on `/sign-in`.
   2. If the domain is configured and SSO is on, the page shows **Continue with your university sign-in**. In
      Optional mode it also shows "Email me a link instead" (default F).
   3. The answer depends only on the domain, so it never reveals an invitation.
   4. EQMS redirects to the provider. When the person comes back, EQMS checks the answer (Backend, below).
   5. It finds the account:
      - first by the linked provider ID (`sub`; for Entra `oid` within `tid`);
      - otherwise by email, only among invited or active accounts of that university, and then links the ID.
   6. Then the usual checks run: not suspended, the person's and the university's access not ended, the
      university active, the plan includes `sso`. An `invited` account becomes `active`.
   7. The person lands on `/dashboard`.
   8. Any refusal shows one generic page: "You cannot sign in with this account. Ask your administrator for an
      invitation." Nothing is created.
3. **Required mode.**
   - An email in the domain from someone who is neither an External Reviewer nor an administrator is offered
     only the SSO button.
   - External Reviewers, University Admins and QA Directors get the emailed link as today.
   - The sign-in page cannot tell these cases apart without revealing a role. So for a configured domain it always
     shows the button, plus "Administrators and external reviewers: email me a link". The API sends a link only to
     those roles and gives the same answer either way.
4. **Lock-out protection.**
   - Required needs a working SSO sign-in first.
   - The break-glass emailed link stays for administrators.
   - The Super Admin can switch SSO to Optional or Off at any time.
   - If the university leaves Enterprise, SSO stops at once: the SSO routes answer `402 plan_required`, discovery
     returns nothing, and everyone falls back to the emailed link.
5. **Removing access.** Disabling someone at the provider does not suspend them in EQMS. Administrators suspend
   them as today. The person's EQMS session can last until its idle or absolute limit (default B).
6. **Unlinking.** If someone's provider account is re-created, a University Admin or QA Director can clear the
   link from the user's row. It is audited, and the next SSO sign-in links again by email (default E).
7. **Secret expiry.** The console shows the end date. The daily reminders job emails the Super Admins 30 and 7
   days before it (default D). After the date, SSO fails with the generic page, and the break-glass link still
   works.

## Backend (proposed)
- **Endpoints:**
  - `POST /v1/auth/link` keeps its answer.
    - For a configured domain the answer adds `{sso: {startUrl}}`.
    - Under Required, links go out only to External Reviewers and the Administer roles; the response is
      identical for everyone in that domain.
    - Rate limits are unchanged.
  - `GET /v1/auth/sso/start?domain=<domain>` (public, rate limited, 20 per IP per 15 minutes):
    1. Creates a single-use login row with a random `state`, `nonce` and PKCE verifier (S256), stored as hashes
       except the verifier itself, valid 10 minutes.
    2. Sets the HttpOnly, Secure, SameSite=Lax cookie `__Host-eqms_sso`, whose hash is in the row. This binds the
       login to this browser.
    3. Answers 302 to the frozen authorization endpoint.
  - `GET /v1/auth/sso/callback?code=&state=` (public):
    1. Redeems the row once (atomic `UPDATE … WHERE used_at IS NULL AND expires_at > now RETURNING`) and requires
       the matching cookie. The cookie is then deleted.
    2. Exchanges the code with the verifier and the client secret at the frozen token endpoint.
    3. Validates the ID token, matches the account and opens a session exactly as `POST /v1/auth/verify` does.
    4. Answers 302 to `/dashboard`. Every failure answers 302 to `/sign-in/sso-refused`.
  - Console, under `/v1/platform/universities/{id}/sso` (Super Admin session and CSRF):
    - `GET`, without the secret;
    - `PUT`, settings; the secret is write-only and a blank keeps it;
    - `PUT …/mode`;
    - `DELETE`.
  - University side:
    - `GET /v1/sso` (Administer right): mode, provider and domains, read-only;
    - `DELETE /v1/users/{id}/sso-link` (Administer right).
- **ID token checks:**
  - Signature against the frozen JWKS endpoint. Only RS256 is accepted; `none`, HS256 and every other `alg` are
    refused.
  - Keys are cached, fetched again once on an unknown `kid`, and at most once a minute.
  - `iss` must equal the configured issuer exactly. For Entra, `tid` must equal the tenant.
  - `aud` must equal the client ID; `azp`, if present, must too.
  - `exp`, `iat` and `nbf` are checked with 2 minutes of skew. `nonce` must equal the row's nonce.
  - Google: `email_verified` must be true and `hd` must be the Workspace domain.
  - Email claim: `email`, or for Entra `preferred_username`. It must be in an allowed domain, and is used only to
    find an account that is not yet linked.
  - A linked account is matched by subject only. If the email claim then names a different person's address,
    EQMS still signs in the linked subject's own account, never the other one. A mismatch is audited as
    `ssoEmailMismatch`, without the addresses.
- **Replay:**
  - A state is redeemed once.
  - A code is useless without the PKCE verifier and the client secret.
  - The nonce ties the token to the login row.
  - The browser cookie stops a stolen callback URL from working in another browser.
- **Network (changes architecture 2.8 and platform.md):**
  - Today only SMTP leaves the API. SSO adds outbound HTTPS from the API to the identity provider: discovery,
    token and keys.
  - Only `https` on port 443.
  - Only to the configured issuer's host and the endpoint hosts frozen at save time (for Entra
    `login.microsoftonline.com`; for Google `accounts.google.com`, `oauth2.googleapis.com` and
    `www.googleapis.com`).
  - Each request resolves the host once, refuses private, loopback, link-local (including `169.254.169.254`),
    multicast, CGNAT and reserved addresses, and connects only to the address it checked (no DNS rebinding).
  - Redirects are not followed. There is a 10-second timeout and a 1 MB response limit.
  - The API stays on the existing `egress` network; no new network or firewall rule on the VM.
- **Sessions, CSRF and audit:**
  - Same `user_sessions` rows, cookie, CSRF token, limits, and eligibility check on every request.
  - New column `user_sessions.method` (`link` or `sso`).
  - Sign-out ends the EQMS session only.
  - Audit (about 7 new actions):
    - `signedIn` gains `details.method`;
    - `ssoSignInRefused` with a reason code only (`no_invitation`, `domain`, `suspended`, `expired`, `token`,
      `state`), never an email or a claim;
    - `ssoEmailMismatch` and `ssoLinkCleared`;
    - platform events `ssoConfigured`, `ssoSecretChanged`, `ssoModeChanged`, `ssoRemoved`, with no secret and
      no client ID in their details.
- **Suspension and access expiry.** Unchanged. They are checked at the callback and on every request, so SSO
  cannot get past them.
- **Data (migration 0014):**
  - `sso_configs`: one per university.
    - Columns: `provider`, `tenant`, `hosted_domain`, `issuer`, `client_id`, `client_secret_enc`,
      `secret_expires_on`, `allowed_domains`, `endpoints` (frozen JSON), `mode`, `last_success_at`,
      `updated_by_label`, `updated_at`.
    - Super Admin sessions write it (`platform_all`). University sessions read every column except the secret
      (column grants).
  - `sso_domains`: `domain`, unique across universities, used for discovery. Read by `eqms_auth` only.
  - `sso_logins`: `state_hash`, `browser_hash`, `nonce_hash`, `verifier`, `university_id`, `expires_at`,
    `used_at`. Only `eqms_auth` can reach it, and rows older than a day are purged.
  - `users.sso_subject`, unique per university.
  - `user_sessions.method`.

## Key management
- **Encryption.** Client secrets, and with this slice the Super Admins' authenticator keys (closing O-7), are
  encrypted with AES-256-GCM (`cryptography`).
  - The associated data is the row's ID and the purpose, so a ciphertext cannot be moved to another row.
  - They are stored as `v1:<nonce>:<ciphertext>`.
- **Where the key lives.** A new value `SECRET_ENCRYPTION_KEY` (32 random bytes, base64) in the root-owned
  `deploy/vm/.env`, mode 600, as architecture 2.8 requires.
  - `openssl rand -base64 32` creates it.
  - The API refuses to start without it once any encrypted value exists.
  - It is never logged, never in the database and never in backups.
  - The operator also keeps it in the password manager, like the backup password.
- **If it is lost:**
  - The encrypted values cannot be read.
  - SSO fails with the generic page and the break-glass emailed link still works for administrators.
  - The Super Admin re-enters each client secret in the console.
  - Each Super Admin enrols their authenticator again (`add-platform-admin --reset-totp`).
  - No university data is lost.
- **Rotation.**
  1. Put the new key in `SECRET_ENCRYPTION_KEY` and the old one in `SECRET_ENCRYPTION_KEY_PREVIOUS`, then
     restart.
  2. `python -m app.cli rotate-encryption-key` re-encrypts every value with the new key, under prefix `v2:`, in
     one transaction.
  3. Remove the previous key and restart.
  4. The command and every decryption are audited as counts only.
- **Backups.**
  - The database backup holds only ciphertext.
  - A restore works fully only with the key that was in use when the backup was taken. Restoring an older backup
    after a rotation needs the previous key.
  - `test-restore.sh` gains a check that every encrypted value decrypts with the configured key, and fails loudly
    otherwise.
  - OPERATIONS.md says to keep each retired key for the backup retention period (3 days) plus a margin.

## Testing
- **API tests (no network).** An in-process OIDC provider through an injected `httpx` transport serves discovery,
  JWKS and token answers, with RSA keys made per test. Cases:
  - happy path, and invited becomes active;
  - second sign-in by subject after an email change;
  - mismatched email claim on a linked subject (signs in only the linked account, audited);
  - no invitation; another university's address; domain not allowed; suspended; access ended; university
    suspended; plan without `sso`;
  - wrong `iss`, `aud`, `tid`, `azp` or `nonce`; expired and not-yet-valid tokens; bad signature;
    `alg: none` and HS256; unknown `kid` (one refetch);
  - Entra `common` refused when saving and in a token;
  - state reused, expired, or from another browser; a code without the verifier;
  - Required: link refused for staff, sent to administrators and reviewers, identical answers; Required refused
    before a first success;
  - the network guard: private, loopback, link-local and metadata addresses, `http`, redirects and unknown hosts
    all refused;
  - the secret and the client ID never in any response, log line or audit row; tenant isolation of
    `sso_configs`;
  - encryption: round trip, wrong key, moved ciphertext, rotation, and the TOTP keys migrated.
- **Route-security test:** `start` and `callback` are added to the public list with their reasons; the console
  and university routes need their sessions and CSRF.
- **Stack check (`stack-sso-check.mjs`) with Dex.**
  - Dex is pinned by digest and lives in `deploy/test/sso/compose.yaml` with profile `sso-test`, plus a static
    test client and synthetic users.
  - It is started only with that file on a local stack and reached at `idp.localhost`.
  - The check covers: Super Admin setup, Optional, a first sign-in links the account, Required, break-glass link
    for an administrator, a refused uninvited user, switching off, and the plan downgrade.
  - A guard in `release.sh` and the backend tests fails if `dex` appears in `deploy/vm/docker-compose.yml`,
    `deploy/vm/platform/compose.yaml` or any file `release.sh` uses.
- **Probes** added to `stack-api-probe.mjs`: forged callback, reused state, missing cookie, `common` issuer.
- **Before a customer goes live:** one supervised test against that customer's real provider, recorded in the
  pilot checklist.

## Security review addendum (to add to `docs/security/security-review-2026-12.md` when built)
- **State, nonce and PKCE:** single-use hashed state bound to a browser cookie; nonce checked in the ID token;
  PKCE S256 with the verifier kept server-side.
- **ID token checks:** RS256 signature against frozen JWKS, exact issuer (never Entra `common`), tenant,
  audience, `azp`, expiry, not-before, issued-at, nonce.
- **Replay:** state redeemed once, code bound to the verifier and the secret, nonce bound to the row, cookie bound
  to the browser.
- **Mismatched email claim:** a linked account is matched by subject only, an email claim never moves a link, and
  linking by email happens only for unlinked invited accounts in allowed domains ("nOAuth").
- **SSRF:** https only, frozen hosts, private and link-local addresses blocked after resolution, no redirects.
- **Secrets:** AES-GCM with the key in `.env`, write-only API, never logged. **O-7 closed** (authenticator keys
  encrypted the same way).
- **Enumeration:** answers depend on the domain only.
- **Lock-out:** break-glass link, Required gate, console override.
- **Supply chain:** `cryptography` and `httpx` pinned, pip-audit clean.
- **Residual risks:**
  - no back-channel logout (a session can outlive the provider account, up to 12 hours);
  - configured domains reveal that the university uses EQMS;
  - whoever controls the VM can read the key.

## Docs that will change
- `docs/features/auth-and-roles.md`: SSO flows, the link under Required, sessions, audit.
- `docs/features/plans.md`: SSO stays "coming", naming no provider, until the first customer's real-provider test.
- `docs/features/sso.md`: from design to built.
- `docs/features/regulators.md` (console) and `docs/features/admin.md`: the SSO panel and the read-only state.
- `docs/features/platform.md` and `2-architecture.md` 2.8: outbound HTTPS from the API to identity providers,
  migration 0014, the new key.
- `docs/API_CONTRACT.md`: the endpoints above.
- `docs/DATA_MODEL.md`: the tables and columns above.
- `api/tests/test_route_security.py`: the public SSO routes.
- `deploy/vm/OPERATIONS.md`: the key (creation, storage, loss, rotation, restore).
- The security review: the addendum, and O-7 closed.
- `docs/pilot/legal-questions.md`: a new question on identity-provider data. The university's provider sends
  EQMS a name, an email and a stable ID at each sign-in. EQMS stores only the ID and uses the email to find the
  invitation. Does the university's agreement with Microsoft or Google cover this?
- `1-requirements.md`, `4-phases.md`, `6-memory.md`.

## Remaining defaults (for owner approval)
| | Default | Reason | Needs owner input? |
|---|---|---|---|
| A | Required can be set only after one successful SSO sign-in at that university | Proves the configuration works before anyone loses the emailed link | No |
| B | Same session limits for SSO (60 minutes idle, 12 hours); sign-out ends only the EQMS session; no back-channel logout | One session model; back-channel logout needs a public endpoint and per-provider work. The cost: someone disabled at the provider keeps access for up to 12 hours unless suspended in EQMS | **Yes**: it is a risk you accept, or ask for a shorter limit for SSO |
| C | Close O-7 in this slice with the same key | The key and code exist anyway, and you asked for it | No (already asked) |
| D | Secret-expiry email to the Super Admins 30 and 7 days ahead, plus the console warning | An expired secret silently breaks SSO for a whole university | No |
| E | University Admins and QA Directors can clear a user's SSO link, audited | They already control invitations and suspension, so it adds no new power, and spares an email to zircomium | **Yes**: say if only the Super Admin should do it |
| F | In Optional mode the sign-in page offers both the SSO button and "Email me a link instead" | Optional means both work; hiding the link would make it Required in practice | No |
