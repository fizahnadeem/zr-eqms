# Single sign-on

| | |
|---|---|
| Requirement IDs | AUTH-3 (P3), plans.md (`sso`, Enterprise only) |
| Phase | 10, slice 5 |
| Status | Built and tested against a local stand-in provider (Dex), 2026-12-08. Not yet tested against a real Microsoft Entra ID or Google provider: that happens once, with the first customer's real provider, before they go live. Since 2026-12-12 (owner decision) plans.md and the pricing page list SSO as available but still name no provider |
| Owner roles | The Super Admin sets it up per university in the console. University staff sign in with it. University Admins and QA Directors see its state, read-only, and can clear a person's link |

## Purpose
Staff at an Enterprise university sign in with their university account instead of an emailed link.

Invite-only stays. SSO proves who someone is. EQMS still decides whether they have an account, and which role.

## Decisions (owner, 2026-12-08)
- **OIDC only.** SAML is deferred until a signed customer cannot offer OIDC.
  - SAML would add older ADFS, Shibboleth without OIDC, and federations such as eduGAIN.
  - It would cost a native XML signature library known for signature-wrapping bugs, certificate rollover per
    university, and about as much work again.
- **Generic OIDC with strict issuer matching and discovery**, documented and tested for Microsoft Entra ID and
  Google.
  - For Entra, only the exact tenant issuer `https://login.microsoftonline.com/<tenant>/v2.0` is accepted.
    `common`, `organizations` and `consumers` are refused when saving and when checking tokens.
  - The console also offers "Other OpenID Connect provider". It is how the Dex stand-in is configured, and it is
    there for a customer whose provider is neither, after a real-provider test.
- **Setup:** by the Super Admin in the console only, per university.
- **Plan:** Enterprise only.
- **Accounts:** invite-only, roles stay in EQMS, no automatic accounts. After the first sign-in, an account is
  matched by the provider's stable ID.
- **Modes:** Off, Optional, Required.
- **Where SSO starts:** the email field on the shared `/sign-in` page. Nothing reveals whether an address is
  invited; the only thing shown is that the domain is configured.
- **Required mode:**
  - External Reviewers keep the emailed link (they have no university account).
  - University Admins and QA Directors keep it as break-glass.
  - Everyone else must use SSO.
  - The Super Admin can switch SSO off at any time.
- **Sessions (default B, owner's answer):**
  - SSO sessions keep the 60-minute idle limit.
  - Their absolute limit is **8 hours**, set in one place (`SSO_SESSION_MAX_HOURS`, default 8). Link sessions keep
    12 hours.
  - Someone removed at the provider keeps EQMS access until their session ends, up to 8 hours.
  - Suspending them in EQMS ends their access at once.
  - Provider logout signals (back-channel logout) are out of scope for now.
- **Clearing a link (default E, owner's answer):**
  - University Admins and QA Directors can clear a person's SSO link. It is audited and the person is emailed.
  - Clearing changes nothing else: no mode, no role, no session.
  - A first sign-in, or the first after a clear, links by email **only when the provider says the email is
    verified**. Without that, it is refused, and the refusal page explains why.
- **Defaults A, C, D and F** accepted as written:
  - A: Required only after one successful sign-in.
  - C: O-7 closed in this slice.
  - D: secret-expiry emails 30 and 7 days ahead.
  - F: Optional mode shows both the SSO button and an emailed link.
- **Test provider:** Dex, a test-only container in its own Compose file and profile. It is never in the VM's
  Compose files and never deployed; a guard enforces this (see Testing).
- **Dependencies:** `cryptography` 51.0.1 and `httpx` 0.29.0 (with `httpcore` 1.0.9) in the running API, pinned,
  and pip-audit clean.

## User flows
1. **Setup (Super Admin, console).** Platform, then Universities, then the university's page, then the
   **Single sign-on** card.
   1. **Provider type.**
      - Microsoft Entra ID: the directory (tenant) ID, a GUID; EQMS builds the issuer from it.
      - Google Workspace: the Workspace domain; the issuer is fixed (`https://accounts.google.com`).
      - Other OpenID Connect provider: the issuer URL (https, no query; a trailing slash is trimmed).
   2. **Client.** The client ID, the client secret and the secret's end date. The secret is write-only: never
      shown again, and a blank field keeps the stored one.
   3. **Email domains** (for example `uni.edu`). A domain can belong to only one university
      (`409 sso_domain_taken`).
   4. **Save and check provider.** EQMS fetches the issuer's discovery document and checks it (see Network):
      - the `issuer` in it matches exactly;
      - every endpoint is `https` on a permitted host;
      - RS256 is offered.

      The hosts are shown and frozen with the setup. Any failure is a `422` with a specific message.
   5. **Redirect URI.** Shown for copying, to register at the provider:
      `https://<site>/api/v1/auth/sso/callback`.
   6. **Mode.** Starts **Off**.
      - Optional and Required need the Enterprise plan (`402 plan_required`; the buttons are disabled with a
        note).
      - Required stays disabled until one successful SSO sign-in (`409 sso_not_proven`).
   7. **Remove** (with confirmation) deletes the setup and its domains. People's links are kept until cleared.

   The card says to test with the university's real provider before switching to Required.
2. **Sign in.**
   1. The person types their email on `/sign-in` and presses **Email me a sign-in link**.
   2. The page first asks `POST /api/v1/auth/sso/discover`. The answer depends only on the email's domain.
   3. Unconfigured domain: the link is sent as before.
   4. Configured domain: the page shows **Continue with your university sign-in**, and:
      - in Optional mode, **Email me a link instead**;
      - in Required mode, **Administrators and external reviewers: email me a link**.
   5. The button goes to `GET /api/v1/auth/sso/start`, which redirects to the provider. The provider returns to
      the callback, where EQMS checks everything (Backend, below).
   6. Finding the account:
      - first by the linked provider ID;
      - otherwise by **verified** email, only among this university's invited or active accounts in an allowed
        domain, and then the ID is linked.
   7. Then the usual checks run:
      - the person is not suspended, and their access has not ended;
      - the university is active and its plan includes `sso`.

      An `invited` account becomes `active`.
   8. The person lands on `/dashboard`.
   9. A refusal lands on `/sign-in/sso-refused?reason=…`. There are five reasons:
      - `unverified`: explains that the university did not confirm the email address;
      - `expired`: the sign-in took too long, or was started in another browser;
      - `busy`: too many attempts;
      - `unavailable`: SSO is not available for that domain right now;
      - `generic`: everything about accounts (no invitation, suspended, linked to another account, wrong
        domain, token problems). It never reveals which.
3. **Required mode.**
   - The page cannot tell roles apart without revealing them, so for a configured domain it always shows the
     button plus the break-glass link.
   - `POST /auth/link` sends a link only to External Reviewers, University Admins and QA Directors, and gives the
     same answer to everyone.
4. **Lock-out protection.**
   - Required needs a working SSO sign-in first.
   - The break-glass emailed link stays.
   - The Super Admin can switch to Optional or Off at any time.
   - If the university leaves Enterprise, SSO stops at once: discovery returns nothing, `start` refuses, and
     everyone falls back to the emailed link.
5. **Removing access.** Disabling someone at the provider does not suspend them in EQMS. Their session lasts at
   most 8 hours. To end access at once, an administrator suspends them in Administration, then Users. The admin
   SSO tab says so.
6. **Clearing a link.** Administration, then Users, then **Clear SSO link** on the person's row (shown only for
   linked people), then confirm.
   - `DELETE /v1/users/{id}/sso-link` forgets the provider ID.
   - It is audited (`ssoLinkCleared`) and emails the person.
   - Mode, role and sessions are unchanged.
   - Their next SSO sign-in links again, only with a verified email.
7. **Secret expiry.**
   - The console shows the end date and an "Ends soon" badge.
   - `reminders.sh` runs `send-sso-secret-reminders` daily, which emails every Super Admin 30 and 7 days before the
     date, once each.
   - After the date SSO fails with the generic page, and the break-glass link still works.
8. **Administrators' view.** Administration, then **Single sign-on** (live only), is read-only. It shows:
   - mode, provider type, domains and last successful sign-in;
   - the 8-hour session note and the suspension advice;
   - break-glass and clearing;
   - the support address for changes.

## Backend
- **Endpoints** (`api/app/routers/sso.py`, `platform.py`, `users.py`, `auth.py`):
  - `POST /v1/auth/sso/discover` (public, 60 per IP per 15 minutes): `{sso: {mode, startUrl} | null}`, by domain
    only. An unknown or malformed address gives `null`.
  - `GET /v1/auth/sso/start?domain=` (public, 20 per IP per 15 minutes):
    1. Writes a single-use `sso_logins` row: hashed state, hashed nonce, the PKCE verifier (S256), the hash of a
       browser token, valid 10 minutes. Rows older than a day are purged.
    2. Sets the HttpOnly, Secure, SameSite=Lax cookie `__Host-eqms_sso` holding the browser token.
    3. Answers 302 to the frozen authorization endpoint.
  - `GET /v1/auth/sso/callback` (public, 40 per IP per 15 minutes):
    1. Claims the row once (`UPDATE … WHERE used_at IS NULL AND expires_at > now RETURNING`) and requires the
       matching cookie. The claim commits even when the attempt is then refused, so a state never works twice.
    2. Exchanges the code with the verifier and the client secret at the frozen token endpoint.
    3. Validates the ID token, matches the account, and opens a session (`method = sso`, 8 hours at most).
    4. Answers 303 to `/dashboard` and deletes the browser cookie. Every refusal is audited and answers 303 to
       `/sign-in/sso-refused`.
  - `POST /v1/auth/link`: unchanged answer. Under active Required SSO it issues a link only for the break-glass
    roles.
  - Console, `/v1/platform/universities/{id}/sso` (Super Admin session and CSRF):
    - `GET` (without the secret; `null` when not set up);
    - `PUT` (save, with the discovery check outside any transaction);
    - `PUT …/mode`;
    - `DELETE`.
  - University: `GET /v1/sso` (Administer right) and `DELETE /v1/users/{id}/sso-link` (Administer right, CSRF).
- **ID token checks** (`api/app/services/oidc.py`):
  - **Signature:** only RS256 (`none`, HS256 and the rest are refused), with a key from the frozen JWKS URL. Keys
    are cached; an unknown `kid` refetches at most once a minute (key rotation).
  - **Issuer and tenant:** `iss` equals the configured issuer exactly. For Entra, `tid` must equal the tenant.
  - **Audience:** `aud` must contain the client ID, and `azp` must equal it when there are several audiences or
    when present.
  - **Time:** `exp`, `iat` and `nbf` with 2 minutes of skew.
  - **Nonce:** `nonce` hashes to the row's nonce.
  - **Subject:** `sub` is required. Entra accounts link by `oid`, others by `sub`; unique per university.
  - **Google:** `hd` must be the Workspace domain.
  - **Verified email:** `email` with `email_verified` true. For Entra, the optional claim `xms_edov` (email domain
    owner verified) also counts. The university's Entra app registration must add the optional claims `email`
    and `xms_edov`.
- **Email claims and linking ("nOAuth"):**
  - A linked account is matched by subject only.
  - If its email claim differs, the linked account (never another) is signed in, and `ssoEmailMismatch` is
    audited without addresses.
  - An unverified email never links (`unverified`). This covers an attacker's provider account carrying a
    victim's address.
  - An account already linked to another subject is refused (`linked_elsewhere`, shown as generic).
- **Network** (`api/app/core/outbound.py`; architecture 2.8, platform.md):
  - Outbound HTTPS from the API to the identity provider only: discovery, token, keys.
  - `https` on port 443 only, no user info in URLs, and only the issuer's host and the frozen endpoint hosts:
    - Entra: `login.microsoftonline.com`;
    - Google: `accounts.google.com`, `oauth2.googleapis.com`, `openidconnect.googleapis.com`,
      `www.googleapis.com`;
    - other providers: the issuer's own host.
  - Each connection resolves the host and connects only to an address it checked. Private, loopback, link-local
    (including `169.254.169.254`), CGNAT, multicast and reserved addresses are refused, including IPv4-mapped
    IPv6. This also stops DNS rebinding.
  - No redirects are followed. Each request has a 10-second limit and a 1 MB response limit.
  - The API stays on the existing `egress` network; there is no new network or firewall rule.
  - Local test only: `SSO_TEST_HOSTS` and `SSO_TEST_CA_FILE` let the Dex stand-in at `idp.localhost:5556` through.
    They work only on a local site with the outbox notifier, and `real_data_problems` refuses real data while
    `SSO_TEST_HOSTS` is set.
- **Sessions, CSRF, audit:**
  - The same `user_sessions` rows, cookie, CSRF token, idle limit and per-request eligibility check.
  - `user_sessions.method` is `link` or `sso`.
  - Sign-out ends the EQMS session only.
  - Audit, 8 new actions (115 in all):
    - `encryptionKeyRotated`;
    - `ssoConfigured`, `ssoSecretChanged`, `ssoModeChanged`, `ssoRemoved` (no secret, no client ID);
    - `ssoSignInRefused` (a reason code only, never an email or a claim);
    - `ssoEmailMismatch`;
    - `ssoLinkCleared`.

    `signedIn` gains `details.method` (`link` or `sso`).
- **Data** (migrations 0014 and 0015):
  - **`sso_configs`**, one per university:
    - columns: `provider`, `tenant`, `hosted_domain`, `issuer`, `client_id`, `client_secret_enc`,
      `secret_set_at`, `secret_expires_on`, `secret_reminded_days`, `endpoints` (frozen JSON), `mode`,
      `last_success_at`, `updated_by_label`;
    - the console writes it (`platform_all`);
    - university sessions read every column except `client_secret_enc` (column grants);
    - `eqms_auth` reads it and updates only `last_success_at`.
  - **`sso_domains`**: `domain` primary key (unique across universities).
  - **`sso_logins`**: `state_hash`, `browser_hash`, `nonce_hash`, `verifier`, `university_id`, `expires_at`,
    `used_at`. Only `eqms_auth` can reach it.
  - **Other columns:** `users.sso_subject`, unique per university; `user_sessions.method`.
  - **0014** widens `platform_admins.totp_secret` for the encrypted form.

## Key management
- **Encryption** (`api/app/core/encryption.py`). AES-256-GCM protects each university's client secret and every
  Super Admin's authenticator key (closing O-7).
  - Format `enc1:<key id>:<nonce>:<ciphertext>`. The key ID is the first 8 hex digits of the key's SHA-256, so
    the right key is chosen during a rotation.
  - The associated data is the purpose and the row's ID (`eqms:sso:<university id>`,
    `eqms:totp:<admin id>`). A ciphertext moved to another row does not decrypt.
- **Where the key lives.** `SECRET_ENCRYPTION_KEY` (32 random bytes, base64) in the root-owned `deploy/vm/.env`,
  mode 600.
  - Create it with `openssl rand -base64 32`.
  - The API and migrate refuse to start without it.
  - It is never logged, never in the database, never in backups.
  - The operator also keeps it in the password manager, like the backup password.
- **If it is lost:**
  - The Super Admin re-enters each client secret in the console.
  - Each Super Admin enrols their authenticator again.
  - Until then SSO fails, and the break-glass emailed link still works.
  - No university data is lost.
- **Rotation** (OPERATIONS.md):
  1. Move the current key to `SECRET_ENCRYPTION_KEY_PREVIOUS`, put a new one in `SECRET_ENCRYPTION_KEY`, and
     restart.
  2. `python -m app.cli rotate-encryption-key` re-encrypts every value in one transaction. It is audited with
     counts only.
  3. Keep the previous key until no backup needs it.
- **Backups and restore.** Backups hold only ciphertext. `test-restore.sh` runs `check-secrets` on the scratch
  restore and fails unless every encrypted value decrypts with the configured keys.

## Testing
- **API tests** (`api/tests/test_sso.py`, `test_encryption.py`; no network). They use an in-process fake provider
  (`api/tests/sso_fake.py`) with per-test RSA keys behind an injected transport.
  - **Console rules:** shared issuers, domain taken, secret required, discovery issuer and host checks, the plan
    and proof gates.
  - **First sign-in:** linking, then matching by subject, and the 8-hour session.
  - **Verified email:** an unverified email refused, including an attacker's provider account carrying the same
    address as an invited person.
  - **Provider rules:** Entra (`common` and `organizations` refused, `tid`, `xms_edov`) and Google (`hd`).
  - **Every ID token check:** signature, `alg` none, HS256, another key, issuer, audience, `azp`, expiry,
    not-before, issued-at, nonce, unknown `kid` with key rotation.
  - **Replay:** state replay, expiry, browser binding, PKCE.
  - **Modes:** Required with break-glass, and Required only after a success.
  - **Clearing:** audit and email; no mode or role change.
  - **Secret reminders.**
  - **Network guard:** address checks, the transport refusing private addresses, URL rules, no redirects, the
    size and time limits.
  - **Encryption:** round trip, wrong key, moved ciphertext, rotation, and the TOTP keys migrated.
- **Route-security test:** discover, start and callback are on the public list with reasons; every other new
  route needs its session and CSRF.
- **Stack check** (`frontend/scripts/stack-sso-check.mjs`), against Dex v2.46.0 pinned by digest in
  `deploy/test/sso/compose.yaml` (profile `sso-test`, mock connector with one synthetic, email-verified person).
  It covers:
  - Super Admin setup, with shared and mismatched issuers refused, and the secret encrypted and never returned;
  - the plan and Required gates;
  - an uninvited person refused;
  - the first sign-in linking the invited person through the browser;
  - Required withholding faculty links while the administrator signs in by link;
  - clearing and re-linking;
  - Off, plan downgrade and removal.

  To run it:
  1. `bash deploy/test/sso/setup.sh`
  2. `docker compose -f docker-compose.yml -f ../test/sso/compose.yaml --profile sso-test up -d --no-build`
  3. `node scripts/stack-sso-check.mjs`
- **Guard:** `deploy/vm/scripts/check-test-services.sh` fails if Dex, `sso-test` or `deploy/test` appears in any
  Compose, release or rollback file under `deploy/vm`. It runs first in `test-backend.sh`, and in `release.sh`
  after the tag checkout.
- **Probes** (`stack-api-probe.mjs`):
  - forged, empty and oversized callbacks;
  - a forged browser cookie;
  - a hostile start domain;
  - role and CSRF checks on the new routes.
- **Frontend:** e2e for the sign-in choices and the refusal page; unit tests for the reasons, both languages,
  and no provider names in user-facing sign-in text.
- **Before a customer goes live:** one supervised test against that customer's real provider, recorded in the
  pilot checklist.

## Security
See the SSO addendum in `docs/security/security-review-2026-12.md`. Residual risks:
- no provider logout signal: a session can outlive the provider account by up to 8 hours;
- configured domains reveal that the university uses EQMS;
- whoever controls the VM can read the key.

## Changelog
- 2026-12-08: designed, defaults answered, built and tested against Dex (phase 10, slice 5).
