# 6. Memory
Update after every session.

## Status (2026-12-11, phase 11 slice 8)
- Phase 0 and phase 1 frontend complete in `frontend/` (Next.js 16, mock data, client store in localStorage).
- Frontend checks pass: lint, typecheck, build, 20 unit tests, 135 Playwright tests (desktop 1440px, mobile 360px, WCAG 2.1 AA in en/light and ar/dark).
- Phase 2 (backend foundation) complete: `api/` (FastAPI), `worker/` (queue + DemoProvider), `deploy/vm/` (Compose, Caddy, Postgres roles). Stack runs locally; memory measured (peak 418 MiB total, see deploy/vm/README.md). 14 api and 21 worker tests pass, including tenant isolation against Postgres.
- Phase 3 (sign-in and tenancy) complete:
  - email-link sign-in, server sessions with CSRF, users and roles in the database, user administration (invite, role, suspend), audit writes
  - checks: 37 api and 21 worker tests (isolation included), 20 unit and 142 Playwright tests
  - stack check `frontend/scripts/stack-auth-check.mjs` passes against the local stack
- Phase 4 (evidence and standards) complete:
  - evidence upload with content sniffing (20 MB), versions, deletion of files and text, criterion links
  - framework import (versioned), worker text extraction (PDF, DOCX, XLSX, images), OCR with Tesseract `ara+eng`, identifier stripping, language detection, chunks
  - exit test passed on the local stack: six synthetic Arabic and English files processed (`frontend/scripts/stack-evidence-check.mjs`)
  - checks: 46 api and 42 worker tests, unit and Playwright tests green
- Phase 5 (AI evaluation) built and passing with the demo provider:
  - GeminiProvider (Vertex AI, ADC, no keys), embeddings (pgvector 768), extraction with AI tag suggestions, retrieval, evaluation, quote check, human review screen, usage endpoint, evaluation set
  - checks: 50 api and 63 worker tests, 23 unit and 165 Playwright tests; stack checks for auth, evidence and AI (`frontend/scripts/stack-ai-check.mjs`) pass
  - demo evaluation set: 54% strict / 62% lenient (en 75/83, ar 36/45), 100% quotes verified, 0 of 2 injections followed (`docs/evaluation/demo-2026-12-03.md`)
  - not done: the Gemini run (accuracy, speed, cost) needs a Vertex AI project, an owner step (rule 3.2.7)
- Phase 6 (demo release) built; demo acceptance passes locally in both layouts:
  - "Delete my data" (`POST /v1/me/deletion`, `erase_user()` in migration 0005): documents, files, text, vectors, name in audit and reviews, account and sessions; confirmation email; last-administrator guard; operator `delete-university`
  - encrypted nightly backups kept 3 days, restore, weekly test restore; monitor every 5 minutes with email alerts on change; tagged release and rollback; daily evidence expiry reminders (migration 0006); `mail-test`
  - shared-platform layout (`EQMS_MODE=platform`, `deploy/vm/platform/`), tested against a stand-in of zr-platform
  - checks: 55 api and 63 worker tests, 21 unit and 135 Playwright tests (after removing sample data), shellcheck clean; `deploy/vm/scripts/acceptance.sh --with-restore`: all 7 items PASS, standalone and platform (`deploy/vm/OPERATIONS.md`, section 8)
  - not done (owner steps): the VM run with real SMTP, DNS and HTTPS; Gemini (Vertex AI project)
- Phase 6 fixes (branch `phase-6-fixes`, found by a live crawl of every screen as three roles, API probes and log review):
  - Vercel Analytics removed: on the self-hosted stack it requested `/_vercel/insights/script.js` on every page (404 and a console error each time)
  - Administration no longer calls `/v1/users` and `/v1/audit-log` for roles that cannot administer (two 403s per visit)
  - a tab left open after signing in as someone else in another tab now re-checks the session on focus and on any 401/403, and reloads or goes to sign-in (it kept showing the old role's buttons, which then failed)
  - signed-in profile and university name are read-only (Save said "saved" and stored nothing); Arabic product name typo fixed; evidence empty state no longer mentions filters when there are none
  - new stack checks: `frontend/scripts/stack-crawl-check.mjs`, `frontend/scripts/stack-api-probe.mjs`
  - checks: 55 api and 63 worker tests, 135 frontend tests, all six stack checks, log scan clean
- Phase 7 (outcomes and course files) built on branch `phase-7`:
  - programmes with PEOs, PLOs, course offerings and CLOs (migration 0007, 10 tenant tables); mapping matrix with levels 1-3, audited; `import-program` command; the demo seed adds the BSCS sample programme
  - marks CSV import per course: all or nothing, line-numbered errors, student IDs replaced by an HMAC (`student_ref`), replaces the course's marks, history kept
  - attainment rules R1-R9 (`api/app/services/attainment.py`, exact fractions, round half up at display only), hand-worked in `docs/evaluation/attainment-worked-example.md`
  - course files: 10-item checklist (8 required), report draft from fixed sentences (en, ar), save, approve (locks checklist, report and marks), print page for PDF
  - live Outcomes and Course Files screens; old client-store slices removed
  - checks: 70 api and 63 worker tests, 24 unit and 138 Playwright tests, `stack-outcomes-check.mjs` (every worked-example figure through the UI) and the crawl pass
  - exit test not yet done (owner step): a QA expert signs the worked example and answers its questions
- Quick sign-in for local testing (on `phase-7`): `DEV_SIGN_IN=true` shows a one-click user list on the sign-in page; it works only with a localhost or `*.localhost` `PUBLIC_URL` and the outbox notifier, so it can never run on the VM.
- Phase 8 (quality operations) built on branch `phase-8`; exit test "Closing-the-loop works end to end" passes on the local stack:
  - self-study editor per criterion (ACC-3): narrative citing evidence by code, missing citations block approval, approval by the Approve right, changed text returns to draft
  - surveys in English, Arabic and Urdu (SUR-1): builder with preview, open/close, public link answered without sign-in (anonymous, rate limited, `survey_university()` in migration 0008), results with counts, mean and texts
  - KPI library with targets, values per period and trends (KPI-1); dashboard per role: My KPIs (by owner role; QA Director and University Admin see all) and open findings and overdue actions
  - audits, findings and corrective actions (AUD-1): finding from an audit, KPI or survey; root cause; actions done only with an existing evidence code; KPI findings close only after an on-target value recorded after raising; close and reopen by the Approve right; full history in `finding_events` and the audit log
  - RSK-1 (risk register) deferred; audit checklists, calendar, KPI benchmarks and "ask" mock-ups removed
  - migration 0008 (9 tenant tables); demo seed adds 6 KPIs, a survey and an audit
  - checks: 79 api and 63 worker tests, 33 unit and 147 Playwright tests, `stack-loop-check.mjs` (the exit test through the UI), outcomes check and crawl pass
  - bugs found by the loop check and fixed: survey link shown as a bare path, mean shown as "4" not "4.0", self-study citations cut to 3 digits (EV-999998 read as EV-999)
- Phase 9 (pilot readiness) built on branch `phase-9`; exit test "Written approval for real data" is an owner step:
  - access expiry: External Reviewers always have an end date (30 days by default, 90 at most); administrators set, change or remove end dates in Administration; reminder email 7 days before (`send-access-reminders`, in `reminders.sh`); banner inside 14 days; operator `set-access-end` for a whole university
  - legal gate: `REAL_DATA_ALLOWED` (default false; the API refuses to start with it unless the site is a real one) plus a written approval per university recorded by the operator (`approve-real-data`, `revoke-real-data`, `pilot-status`; table `real_data_approvals`, read-only for the app); "Synthetic data only" banner on every page and in upload and marks import; Pilot readiness tab in Administration; migration 0009
  - security review `docs/security/security-review-2026-12.md`: route-security test over all 68 routes; fixed shadcn as a production dependency (30 advisories, now 0), missing CSP and `X-Powered-By`, survey tokens in request logs; pip-audit and gitleaks clean; open items O-1 to O-6 (independent pentest is an owner step)
  - pilot docs: `docs/pilot/README.md` (checklist for 1.6), `real-data-approval.md` (form and JSON), `legal-questions.md`
  - checks: 90 api and 63 worker tests, 152 Playwright-run tests (35 unit), `stack-pilot-check.mjs`, loop check and crawl pass
- Phase 10 (full product) in progress on branch `phase-10` (from `phase-9`). Slice 1, Super Admin console and regulators by region (REG-1), built:
  - Super Admin sign-in outside every university: emailed link plus authenticator code (RFC 6238), own cookie `__Host-eqms_platform` and CSRF; accounts by `add-platform-admin` (key printed once)
  - catalogue of 16 regulators (`api/app/seed/regulators.json`), rule documents (PDF, DOCX, editions), framework versions per regulator; universities created in the console with a primary regulator plus extras; framework versions switched on per university (copied into its tables; switched off is hidden, reviews kept); migration 0010 with RLS (`platform_all`, `allocated_reads`, restrictive `in_use`)
  - universities can no longer import frameworks (`POST /v1/frameworks` gone); read-only Regulator page for every role with "email info@zircomium.com"; five demo universities (PK HEC, UK OfS+QAA, US MSCHE+ABET, UAE CAA, KSA NCAAA)
  - console at `/platform` (universities, university detail, regulators, regulator detail, activity) in English and Arabic; 11 new audit actions (59 in all)
  - checks: 97 api and 63 worker tests, 165 Playwright-run tests (35 unit), `stack-regulators-check.mjs` plus crawl, evidence, loop, pilot, outcomes and AI stack checks pass
  - stack scripts that call the API from Node import `frontend/scripts/localhost-dns.mjs`: Node 26 on Windows no longer resolves `*.localhost`
- Phase 10 slice 2, plans and invoices (COM-1), built on `phase-10`:
  - Basic (accreditation, self-study, evidence, Regulator page, administration; primary regulator only; 25 users, 10 GB), Pro (adds AI, outcomes and course files, surveys, KPIs, audits, extra regulators; 150 users, 100 GB), Enterprise (adds SSO; no user limit, 1 TB). Chosen by Claude at the owner's request; table in `api/app/core/plans.py`, repeated in `frontend/lib/constants.ts` and the worker's `AI_PLANS`
  - enforced in the API (`402 plan_required`, `plan_user_limit`, `plan_storage_limit`) and the worker (no AI analysis on Basic); pages show a plan gate; public survey links of plans without quality answer 404
  - Super Admin sets the plan (`set_university_plan()`, Super Admin sessions only) and writes invoices: draft, send (emails University Admins and QA Directors), mark paid or void; universities see sent invoices in Administration → Plan and billing; no online payment; public `/pricing` says "Ask for a quote", no prices
  - migration 0011 (existing universities became Enterprise, new ones default to Basic); 5 new audit actions (64 in all); `docs/features/plans.md`
  - checks: 102 api and 64 worker tests, 169 Playwright-run tests (35 unit), `stack-regulators-check.mjs` (now also plans and invoices) and crawl, evidence, loop, pilot, outcomes and AI stack checks pass
  - next slices: academics (ACD-1), governance (GOV-1), SSO (AUTH-3)
- Phase 10 slice 3, academics (ACD-1), built on `phase-10`:
  - owner decisions (2026-12-07): faculty profiles only for user accounts, written by the person; early warnings from marks for now because an LMS is planned for the next sprint (attendance and LMS-inactivity flags then); students stay pseudonymous codes
  - curriculum versions per programme with 1-6 approval steps done in order by the Approve right (return clears them; approved is final; "in force" by date); question bank tied to a course CLO (author cannot review; approval after review; edits return to draft; hidden from External Reviewers; text never in logs); rubrics with weights adding to 100 and optional CLO per criterion; faculty profiles with courses matched by instructor name and a workload limit set by administrators; early warnings (below pass mark, missed assessment, average down 10+ points) with a lookup by student ID that is never stored
  - migration 0012 (5 tenant tables); 16 new audit actions (80 in all); academics in the `outcomes` plan feature (Pro, Enterprise); demo seed `sample-academics.json`; `docs/features/academics.md`
  - checks: 108 api and 64 worker tests, 173 Playwright-run tests (39 unit), `stack-academics-check.mjs` plus crawl, outcomes, regulators, loop, evidence, pilot and AI stack checks pass
  - next slices: governance (GOV-1), SSO (AUTH-3)
- Notifications bell fixed (2026-12-08, own commit on `phase-10`): `GET /v1/notifications` feeds the bell for signed-in users (evidence expiring or expired, tags to review, overdue actions, and since slice 4 overdue meeting actions and policy reviews); read state kept per user in the browser
- Phase 10 slice 4, governance and vendors (GOV-1), built on `phase-10`:
  - owner decisions (2026-12-08): governance in the `quality` plan feature (Pro, Enterprise), switchable in one place (`GOVERNANCE_FEATURE` in `api/app/core/plans.py` and `frontend/lib/constants.ts`); windows 60 days (policy review), 12 months (due diligence), 90 days (contract end) in `api/app/core/windows.py`
  - committees with members and a chair title, meetings with minutes (20,000 characters, privacy notice in the editor) and action items, approved minutes final (operator reopens in the database), policy register with versions (summary plus optional existing evidence code; one draft and one approved; review state computed), decision log, vendors register with owner, due diligence and contract state; External Reviewers see approved minutes only
  - public page `/transparency/{slug}` per university, off by default, switched on by an administrator with a contact email; shows published committees (chair title, no names) and published policies in force; no accreditation status; unknown or off gives the same 404; old `/transparency` redirects to `/pricing`
  - migration 0013 (9 tenant tables, `transparency_settings` instead of university columns); 27 new audit actions (107 in all); `GET /v1/governance/people` for owner pickers; demo seed `sample-governance.json`; dashboard overdue card includes meeting actions
  - checks: 116 api and 64 worker tests, 179 Playwright e2e and 48 unit tests, `stack-governance-check.mjs` plus auth, crawl, evidence, AI, loop, outcomes, pilot, regulators and academics stack checks pass
  - next slice: SSO (AUTH-3), only when the owner says
- Slice 4 accepted by the owner (2026-12-08). Follow-ups on `phase-10`: a public-page leak test (marker in every private field, exact key sets, drafts, superseded and unpublished hidden, off or suspended answers byte for byte like an unknown slug); legal question 4 corrected (deletion only on request or by `delete-university`; ending access deletes nothing), pilot docs aligned
- SSO (AUTH-3, slice 5) design written in `docs/features/sso.md`: OIDC only (SAML deferred), Super Admin console setup per university, Enterprise only, invite-only with subject binding, modes Off, Optional and Required, break-glass emailed link, AES-GCM secrets with `SECRET_ENCRYPTION_KEY` (closes O-7), 12 owner decisions listed. Nothing built until the owner approves
- SSO design approved in principle (owner, 2026-12-08); answers folded into `docs/features/sso.md`: generic OIDC with exact issuer (never Entra `common`), documented and tested for Entra and Google only; SSO offered from the shared sign-in page by domain; Required keeps the emailed link for External Reviewers, University Admins and QA Directors; Dex as a test-only container in its own Compose file and profile, never on the VM; no real Entra or Google test accounts now (test once against each customer's provider before go-live; plans.md says "coming"); `cryptography` and `httpx` approved for the running API (pin, pip-audit). Added: outbound HTTPS from the API restricted to frozen issuer hosts with private and link-local addresses blocked, key management (`SECRET_ENCRYPTION_KEY` in `.env`, loss, rotation, restores), security addendum, O-7 closed. Defaults A-F waiting for approval (B session limits and E unlinking need the owner's input)
- Merging (owner, 2026-12-08): the owner fast-forwards main to `phase-10` only (`--ff-only`), after tagging `pre-phase-merge` at 12442a5; older branches kept until verified. Claude then runs the full checks once on main and reports the counts. Claude never touches main
- Merge plan given to the owner (2026-12-08): branches phase-6 to phase-10 stack linearly on main (12442a5), so each merge is a fast-forward; migrations 0001-0013 form one chain with head 0013 (0015 after slice 5)
- Phase 10 slice 5, single sign-on (AUTH-3) and encrypted secrets, built on `phase-10` (2026-12-08), 6 commits from 7637fd8:
  - owner answers: SSO sessions 60 minutes idle and 8 hours absolute (`SSO_SESSION_MAX_HOURS`, one setting); no provider logout signal; University Admin and QA Director clear SSO links (audited, emailed, no mode or role change); first link only with a provider-verified email (`email_verified`, Entra `xms_edov`), else refused with an explanation; A, C, D, F accepted
  - O-7 closed: AES-256-GCM `enc1:<key id>:<nonce>:<ct>` bound to purpose and row; `SECRET_ENCRYPTION_KEY` (+ `_PREVIOUS`) in `.env`; CLI `encrypt-secrets` (run by migrate), `rotate-encryption-key`, `check-secrets` (run by `test-restore.sh`); migration 0014
  - OIDC: Entra (exact tenant GUID; common, organizations, consumers refused), Google (`hd`), other OIDC (used by Dex); discovery checked and endpoints frozen; RS256-only token checks; outbound guard `api/app/core/outbound.py` (https 443, issuer hosts only, resolved-address check, no redirects, 10 s, 1 MB); migration 0015 (`sso_configs`, `sso_domains`, `sso_logins`, `users.sso_subject`, `user_sessions.method`)
  - UI: sign-in form asks `/auth/sso/discover` first; `/sign-in/sso-refused` (5 reasons); console Single sign-on card; admin Single sign-on tab and Clear SSO link; 8 new audit actions (115 in all); no provider named as working in user-facing words
  - Dex v2.46.0 (pinned by digest) in `deploy/test/sso/` only, profile `sso-test`; `setup.sh` makes a throwaway CA, cert and client secret in the ignored `runtime/`; guard `deploy/vm/scripts/check-test-services.sh` in `test-backend.sh` and `release.sh`
  - checks: 135 api and 64 worker tests, 51 unit and 138 e2e tests (189 Playwright), `stack-sso-check.mjs` against Dex, `stack-api-probe.mjs` (61 probes, SSO added) and auth, crawl, evidence, AI, loop, outcomes, pilot, regulators, academics, governance and deletion stack checks pass; pip-audit clean; gitleaks 4 synthetic findings (sample survey tokens from the first import; the old test key literal, now derived)
  - plans.md and pricing still say SSO is "coming" until a real-provider test with the first customer
- Phase 11 (pilot completion, branch `phase-11` from main 84a59db), slice 1 role scoping (AUTH-2) built:
  - migration 0016: `colleges`, `user_programs`, optional `users.college_id`, `programs.college_id`, `courses.instructor_id`, `documents.program_id`, `quality_audits.program_id`; backfill by unique exact name match
  - `services/scope.py` (rule and who-sees-what table), `services/scoping.py`, `routers/scoping.py`: `/me/scope`, colleges, programme college, user scope, `/instructors`, course instructor; scope checks in outcomes, course files, academics, evidence and audits; 6 audit actions (121 in all)
  - academics faculty profiles use `courses.instructor_id` (name-matching limit fixed)
  - UI: Administration Colleges tab and Users → Scope dialog; Outcomes Instructors tab; evidence `canChange` and programme link by exact match; audit Programme select
  - screens hide change buttons outside the scope (`lib/hooks/use-scope.ts`, `GET /v1/me/scope`): curriculum, questions, rubrics, mapping, marks import, instructors
  - tests: `test_scoping.py`, route-security scope guard, `tests/unit/scoping.spec.ts`; outcomes and academics stack checks updated (Faculty now read the curriculum; the QA Director drafts it)
  - checks: 141 api and 64 worker tests, 53 unit and 138 e2e tests (191 Playwright); stack checks auth, crawl, evidence, AI, loop, outcomes, pilot, regulators, academics, governance, deletion, API probe and SSO (Dex) pass. The in-memory link rate limit (O-3) trips when every stack check runs back to back; restart the API between runs
- Phase 11 slice 2 (privacy and input quality) built:
  - name stripping: labelled lines ("Prepared by:", "Name:", "إعداد:", "الاسم:") and signature blocks, English and Arabic, rule-based; recall set `worker/evalset/redaction.py` (en 79%, ar 86%, no protected word lost); limits in `docs/evaluation/redaction.md`
  - Arabic OCR: `tessdata_best` measured (0.883 vs 0.867 pipeline, mixed on direct and degraded pages, memory under 100 MiB both); not adopted
  - "Download my data" (`POST /v1/me/export`, audited `personalDataExported`); notification preferences on the server (`/v1/me/notification-preferences`, `users.notification_prefs`, migration 0017); expiry reminders respect them
  - daily purge of expired sign-in links and sessions (`purge-sign-ins` in `reminders.sh`, `eqms_auth` DELETE grant); retention options documented in `docs/features/settings.md` (no automatic retention)
  - checks: 144 api and 66 worker tests, 192 Playwright; every stack check and SSO pass; API probe now loads the localhost DNS helper
- Phase 11 slice 3 (AI assistant and drafting, AI-4) built:
  - assistant drawer live: question, answer marked "AI suggestion", sources with evidence links and checked quotes; signed-out, plan, loading, empty, error, no-evidence and withheld states (en/ar)
  - `POST /v1/assistant/ask` and `/v1/assistant/draft` (plan `ai`, CSRF, 30 per person per hour); worker listener `worker/worker/assistant.py`, steps `worker/worker/llm/assist.py` (demo and Gemini through one interface)
  - "AI suggestion" in the self-study editor and the course report, inserted only on click, never saved by itself
  - evaluation `python -m worker.evalset.assistant` (`docs/evaluation/assistant.md`)
  - checks: 147 api and 72 worker tests, 194 Playwright; every stack check (AI check now asks the assistant and drafts) and SSO pass; log scan clean, no question text in any log
- Phase 11 slice 4 (dashboard and reporting) built:
  - `GET /v1/dashboard`: readiness per framework, PLO attainment by term and by programme (scoped, plan-gated), deadlines for 90 days; AI insights card removed and marked Planned
  - audit log filters (action, person, dates) and paging (`before` cursor); `POST /v1/exports/{users|audit-log}` CSV (Administer, audited `dataExported`, formula-safe, BOM); demo CSV given the same guard
  - invoice print page `/admin/invoices/{id}/print` (browser print to PDF)
  - checks: 151 api and 72 worker tests, 197 Playwright; every stack check (new `stack-reporting-check.mjs`; pilot and regulators checks now read audit cells, not the filter's options) and SSO pass; log scan clean
- Phase 11 slice 5 (workflow completions) built (migration 0018):
  - criteria flag "New evidence" since the last AI evaluation, with a notice next to Evaluate again; nothing runs automatically
  - course file checklist items link to evidence codes; an approver reopens an approved file with a note (audited, note length only)
  - PEO, PLO and CLO statements and PLO/CLO targets edited on the Outcomes screen (audited, scoped; CLOs locked while the course file is approved); rules R1-R9 unchanged
  - KPIs edited (code and unit fixed), retired (values refused, 409) and restored; "Show retired KPIs"
  - corrective action owners picked from accounts (`GET /v1/action-owners`), daily reminder emails for actions due within 7 days or overdue, once per due date, honouring "Actions due" (`auditDue`); `send-action-reminders` in `reminders.sh`
  - term dates (Outcomes → Terms, administrators): trends order terms by start date
  - checks: see the log row of 2026-12-10
- Phase 11 slice 6 (hardening) built:
  - nonce-based CSP from `frontend/proxy.ts` (O-2 closed); API responses get `default-src 'none'`
  - every Compose service `no-new-privileges` and `cap_drop: ALL` (Caddy adds `NET_BIND_SERVICE`, db adds five for its entrypoint) (O-4 closed), proven with backup, test-restore and a full `restore.sh` on the local stack
  - security review addendum (O-14: styles keep `'unsafe-inline'`)
  - zircomium mark (owner's logo, 2026-12-11) in the shell, sign-in pages, console, pricing and print headers; favicons and Apple icon rebuilt from it
  - web Dockerfile installs with lower pnpm concurrency and a long fetch timeout (pnpm segfaulted and the registry was slow after a Docker restart)
- Phase 11 slice 7 (risk register and mock reviewer) built (migration 0019):
  - risk register (RSK-1) as a Risks tab under Audits: likelihood × impact with fixed level bands, owners by account or name, status, review date, 5 × 5 heatmap that filters the list, finding links; plan feature `quality`; four audit actions (135 in the frontend list)
  - mock reviewer (ACC-4) live: `GET /v1/frameworks/{id}/mock-review`, ten rules over decisions, evidence, expiry, self-study and AI state; questions worded on the screen in en/ar
  - Delete my data now also relabels actions owned by account (a slice 5 gap) and risks owned or added
  - loop stack check covers both
  - strategy (GOV-1 part), built after slice 8 (migration 0020): strategic goals with owners and periods measured by linked KPIs, in a Strategy tab under Governance; four audit actions (139 in the frontend list); governance stack check extended
- Phase 11 slice 8 (local walkthrough) built:
  - `docs/LOCAL_TEST_GUIDE.md`: start/stop/reset, accounts, samples, outbox, 19 numbered test scripts (feature by role, en and ar), role table, automated checks, what cannot be tested locally, Gemini with ADC, troubleshooting
  - `deploy/local/eqms.ps1` (start, seed, accounts, open, outbox, link, superadmin, code, status, logs, stop, reset) and `deploy/local/gemini-adc.yml`
  - `app.cli seed-walkthrough`: six roles with scope in the five demo universities (local only); migrate now gets `PUBLIC_URL`
  - `stack-crawl-check.mjs --walkthrough`: every screen as every seeded role, en and ar, via the quick sign-in
- Docs synced with the code (2026-12-07): features README (governance, vendors, assistant rows), platform.md (Gemini built, migrations 0001-0012, job kinds), legal-questions.md (backups 3 days; 7 is the configuration cap), admin.md and app-shell.md (client store only in demo mode and for modules without a backend; signed-in notifications gap), settings.md (access expiry does not delete data), API contract accreditation rows (live only). Governance design proposed, waiting for owner approval
- Feature backends built: platform and operations, sign-in and roles, administration, evidence (with expiry reminders), framework import, accreditation status, review and self-study, AI evaluation, data deletion, outcomes and course files, surveys, KPIs, audits and actions, access expiry and the real-data gate, regulators and the Super Admin console, plans and invoices, academics, governance and vendors.
- Next: owner merges `phase-6`, `phase-6-fixes`, `phase-7`, `phase-8`, `phase-9`, then `phase-10`; owner collects each regulator's official documents and framework files for the console; QA expert sign-off for phase 7; deploy to the VM (`deploy/vm/OPERATIONS.md`, section 1) with real SMTP; Vertex AI set-up and the Gemini evaluation run; before real data the owner steps in `docs/pilot/README.md` (legal and residency review, signed DPA, independent pentest, Arabic AI-label check, signed approval); owner sets real prices and decides whether the plan contents suit; before deploying phase 10, `SECRET_ENCRYPTION_KEY` in the VM `.env` and the password manager (OPERATIONS.md section 11); before an SSO customer goes live, one supervised real-provider sign-in (pilot checklist item 8)

## Decisions
| Decision | Detail |
|---|---|
| Product | EQMS replaces the HR screening agent in the GCP plan |
| Markets | Pakistan and GCC |
| Frontend | Next.js, started in v0 |
| Backend | FastAPI, worker, PostgreSQL + pgvector |
| Hosting | One VM in Doha with Docker and Caddy |
| AI | Gemini on Vertex AI, replacing Groq |
| Data | Synthetic only in the demo |
| LMS | Skipped for now |
| Feature docs | One md file per feature in `docs/features/`, completed once frontend and backend are built (rule 3.8) |
| App folder | `frontend/` (not `web/`); architecture 2.6 updated to match |
| API and data docs | `docs/API_CONTRACT.md`, `docs/DATA_MODEL.md` (moved from `frontend/docs`) |
| Verdict states | met, partial, missing, unclear; an AI quote that does not match its source exactly becomes unclear |
| Python tooling | Runs in Docker (`dev` image target): Windows Application Control blocks virtualenv executables on the workstation |
| Database roles | eqms_owner (migrations), eqms_app (api tenant data), eqms_auth (api sign-in only, the one cross-university user lookup), eqms_worker (worker); RLS on every tenant table via `app.university_id` |
| Sign-in | Email link with the token in the URL fragment, stored hashed, single use, 15 minutes; server-side sessions (`__Host-eqms_session`, idle 60 min, absolute 12 h); CSRF header on writes; the browser reaches the API only through the web proxy `/api/v1/*` |
| HR agent reuse | Auth, sessions, CSRF, rate limiter, SMTP/outbox notifier, bilingual emails and the same-origin proxy were adapted from `D:/zircomium/agents/recruitment-screening`. Not adopted wholesale, so nothing was renamed. That repo is read only from here. |
| Shared platform | The HR agent's `zr-platform` stack (one shared Caddy and Postgres, `add-agent-db.sh`) matches architecture 2.10. Moving EQMS onto it is deferred to phase 6 (demo release). |
| Evidence storage | Files on the `evidence-files` volume under a random key; the API writes, the worker reads only; kind sniffed from bytes on both sides |
| Parsing stack | pypdfium2, python-docx, openpyxl, Pillow, Tesseract binary (Debian `ara`, `eng`): permissive licences, no PyMuPDF (AGPL) |
| Arabic OCR | Scans are OCR'd at native resolution; Arabic-dominant pages are re-read with `ara` alone. Debian's fast model gives about 0.8 similarity on synthetic scans; consider `tessdata_best` before the pilot |
| Identifier stripping | Regex shapes (email, phone, IBAN, CNIC, Emirates ID, 9+ digit IDs) before storage; from phase 5 also names after a title (Dr., Prof., الدكتور, د.); names without a title are not detected |
| Cross-tenant integrity | Phase 4 tables use composite (`university_id`, `id`) foreign keys, because foreign key checks bypass RLS |
| Demo mode | Without `AUTH_REQUIRED=true` or an API, the app opens an empty workspace with the demo role switcher; Playwright runs this way and creates its own records through the UI |
| No sample data in the frontend | Decided 2026-12-04: every `features/*/data.ts`, the store seed, sample verdicts and narratives, org names and canned assistant answers were removed. Modules without a backend show "not connected to a data source yet". Backend seed (demo university, 5 frameworks) and test fixtures stay |
| Job queue | PostgreSQL `jobs` table with SKIP LOCKED; worker concurrency 10 |
| Images | Built with `docker build`; Compose bake asked for an extra filesystem permission on this workstation |
| Gemini SDK | google-genai (3.7.0 locked) in Vertex mode with Application Default Credentials; it uses `httpx2`, not httpx. SDK retries off; our own backoff on 429, 5xx and timeouts |
| Verdict and review | A verdict is the AI's suggestion (stored after the quote check); a criterion's status comes only from the latest human review, "unclear" until then (rule 3.2.8). Reviews outlive deleted verdicts |
| Worker job rights | The worker's "claim any job" policy became separate SELECT and UPDATE policies, so it can INSERT jobs only for its current university |
| Embeddings | 768 dimensions, stored with the model name; vectors from another model are re-made on demand, never compared. Exact cosine search for now |
| Evaluation set | `worker/worker/evalset` (24 evaluate, 6 extract synthetic cases, en/ar/mixed); re-run on every model change, Arabic checked separately |
| Data deletion | "Delete my data" happens at once (not queued): one `SECURITY DEFINER` function `erase_user()` deletes the person's documents and account and writes "Deleted user" over their name; backups expire in 3 days, so the 7-day promise holds. The last active administrator cannot delete themselves |
| Backups | `deploy/vm/backup/`, pattern from the HR agent: `pg_dump` custom format with owners and grants, evidence volume, AES-256 (PBKDF2), `/srv/zr/backups/eqms`, 3 days, weekly test restore. On the VM disk only (off-VM copy needs approval) |
| Monitoring | `monitor/monitor.sh` every 5 minutes, alerts by the app's own SMTP (`send-alert`) only when failing checks change. Cloud Monitoring uptime check suggested, needs approval |
| Deploy layouts | `EQMS_MODE=standalone` (own Caddy and Postgres) or `platform` (shared zr-platform Caddy and Postgres, decided in phase 3 notes). Ops scripts read the mode through `deploy/vm/lib.sh` |
| Releases | `scripts/release.sh <tag>`: backup, build images tagged with the version, start, wait for the monitor; `rollback.sh [--restore]` |
| Line endings | `.gitattributes` keeps LF; Python edits on Windows must write with `newline='
'` (CRLF broke shell scripts in containers) |
| Attainment | Equal assessment weights; student CLO score = mean of their marks; pass threshold per programme (default 50); programme PLO pools CLOs (not an average of courses); exact fractions, round half up for display only; open to QA expert review |
| Student IDs | Never stored: HMAC-SHA256 of university id and student id, key derived from the proxy secret |
| Closing the loop | Finding status is derived (open, actionPlanned, verifying, closed), never set by hand; an action is done only with an existing evidence code; a KPI finding needs a value recorded strictly after it was raised that meets the target; close and reopen need the Approve right and a note |
| Surveys | Anonymous: responses store language, answers and time only; questions fixed once opened; public route rate limited 30 per address per 15 minutes |
| RSK-1 | Risk register (P3) deferred from phase 8 |
| Dates | `frontend/lib/clock.ts` uses the real date (the fixed demo date went with the sample data); tests use dates relative to today |
| Branches | Owner rule (2026-12-04): never push to main; one branch per phase; the owner merges |
| Regulators (REG-1) | Owner, 2026-12-06: a university has one primary regulator plus extras; universities report problems by email to info@zircomium.com (no in-app form); the whole catalogue (16 regulators) is loaded; Qatar's regulator is NCQAA. Only the Super Admin imports frameworks |
| Plans (COM-1) | Owner asked Claude to choose (2026-12-06): Basic (core accreditation, primary regulator, 25 users, 10 GB), Pro (adds AI, outcomes, quality, extra regulators; 150 users, 100 GB), Enterprise (adds SSO; unlimited users, 1 TB). Enforced in the API and worker. Invoices written and sent by the Super Admin, paid outside the app; no prices published ("Ask for a quote") |
| Academics (ACD-1) | Owner, 2026-12-07: faculty profiles only for user accounts, written by the person; early warnings from marks only until the LMS (next sprint) adds attendance and activity; students stay pseudonymous codes. Academics sits in the `outcomes` plan feature |
| Governance scope (GOV-1) | Owner, 2026-12-07: slice 4 is committees and members, meetings with minutes and action items, policy register with server-computed review state, decision log, vendors register, and a real /transparency page showing only what a person approved. Strategy, workflows and report builder are out for now ("Planned"). The plan feature for governance is the owner's decision. Design to be approved before building |
| Governance build (GOV-1) | Owner, 2026-12-08: `quality` plan feature, check in one place so it can move to Basic; one public page per university, off by default, no accreditation status, same 404 for unknown and off; no names on it, only the chair's title; approved minutes final, corrections in the next minutes, operator can reopen; policy = summary plus optional checked evidence code; windows 60 days, 12 months, 90 days in one constants file; External Reviewers see approved minutes only; names typed into minutes accepted with an editor notice, a legal question and a known limit; strategy, workflows and report builder stay "Planned" (not slice 5) |
| SSO build (AUTH-3) | Owner, 2026-12-08: build approved with answers: 8-hour absolute limit for SSO sessions in one setting (60 minutes idle kept), removal at the provider documented, suspension ends access at once, provider logout out of scope; University Admin and QA Director may clear a link (audited, emailed) without changing mode or role; linking by email only with a provider-verified email, refused and explained otherwise; sign-in page always shows the SSO button plus the break-glass link for configured domains; Dex test-only with a guard; plans.md says "coming" until a real-provider test; the UI names no provider as working |
| Scope rule (AUTH-2) | Claude, phase 11 (owner delegated design choices): out of scope is `404 not_found` for single records and every change, lists filter, a missing right stays `403`. One rule, tested per route in `test_scoping.py` |
| Scope model (AUTH-2) | Minimum model: `colleges` + `users.college_id` for Deans, `user_programs` for Coordinators, `courses.instructor_id` for Faculty. QA Director, University Admin and External Reviewer (read-only) see the whole university. Empty scope sees nothing |
| Unscoped records (AUTH-2) | Records with no programme (university-wide evidence, audits without a programme, KPI and survey findings) stay open to everyone with the right, as before. Evidence uploads are not scoped (Basic has no programmes); a programme is attached only by exact code or name match among programmes the uploader sees |
| Scoped reads (AUTH-2) | Programme-level data (programmes, courses, curriculum, questions, rubrics, early warnings, course files) is read-scoped; evidence, the quality loop, KPIs, surveys, self-study and governance are read university-wide (shared quality record). Faculty read programme pages of the programmes they teach in |
| Instructors (AUTH-2) | Assigning needs the Review right plus the course in scope; the instructor must hold a teaching role; candidates via `GET /v1/instructors` (id and name only). Programme import stays Administrator-only |
| Faculty and curriculum (AUTH-2) | Curriculum versions are programme-level, so Faculty read them but no longer draft them; Coordinators and Deans of the programme (and QA Directors) do. Questions and rubrics follow the course, so Faculty keep them for the courses they teach |
| Name stripping (slice 2) | Rule-based only (labels, titles, signature rules, shapes); no NER library (would be a new dependency). Values with body words (council, committee, مجلس, لجنة) or digits stay. Expected misses kept in the recall set so numbers are honest |
| Arabic OCR model (slice 2) | Keep Debian's fast `ara` model: `tessdata_best` gain within noise on synthetic scans, 12.6 MB external download. Re-measure with real-looking scans before pilot |
| Personal export (slice 2) | JSON via POST (CSRF, audited), generated on request and never stored; evidence metadata only (no files or text); own audit entries without details (they can name others), capped at 5,000 |
| Notification preferences (slice 2) | JSONB on users; defaults as before (early warnings off). Evidence expiry and actions due take effect; early warnings and weekly digest are stored and labelled "Not sent yet" |
| Purge and retention (slice 2) | Expired sign-in links and sessions purged daily, one day after they end. No automatic retention of records: options A-D documented, recommend A plus report-only B on request |
| Assistant transport (slice 3) | Postgres LISTEN/NOTIFY, not the job queue (which stores payloads and results): the API LISTENs on `assistant_<random id>`, NOTIFYs `assistant_request`, waits 45 s; the worker answers in parts under 7,000 bytes. Nothing is written but `llm_usage` (tasks `assist`/`draft`, no job). Postgres keeps `log_statement=none` (now explicit in Compose). No new dependency or service |
| Assistant scope and limits (slice 3) | Ask: anyone signed in, searching university-wide evidence plus evidence of programmes in their scope. Drafts: Edit right; course report also needs `outcomes`, scope and imported marks. 30 calls per person per hour (in memory, like O-3). Not audited: nothing is stored or changed; saving a suggestion is audited as before |
| Assistant checks (slice 3) | Citations checked like verdict quotes; an answer with no checked citation is withheld (`unsupported`). Unknown evidence codes in self-study drafts become `[?]`. A course narrative with any number not in the computed figures is withheld (`rejected`). Course narratives get figures from the existing deterministic draft, so the model never computes. Suggestions are only put in the editor on a person's click, never saved |
| Assistant evaluation (slice 3) | 16 questions (8 en, 8 ar: answerable, unanswerable, injection, cross-language) and 4 drafts. Demo: abstain, injection and citation validity 100% in both languages; cross-language misses expected (demo matches words). Safety rows are a regression test |
| Dashboard (slice 4) | One read-only aggregate endpoint computed per request, nothing cached. Readiness uses the accreditation screen's weights. Trend = mean of programme PLO attainment per term; comparison = mean PLO attainment per programme over all marks; programmes without marks named, never drawn as 0. Deadlines: 90 days, 12 items, from evidence expiry, audits (external = visit), actions due, surveys closing |
| Exports (slice 4) | POST (CSRF applies) returning CSV, built per request, never stored; audited with dataset and row count; apostrophe prefix for cells starting = + - @ tab CR; UTF-8 BOM. Audit export caps at 50,000 rows and shares the log's filters; no details column (details can name others) |
| Audit paging (slice 4) | Keyset paging by (created_at, id) with the last entry's id as `before`; default page stays 200 so existing callers are unchanged, the screen asks for 50. Actor filter is a literal substring |
| Invoice print (slice 4) | A print-styled page from the existing `/v1/plan` data; the browser saves PDF. Issuer shown as Zircomium with the contact email; no tax or bank fields (payment is arranged outside the app) |
| New evidence flag (slice 5) | Computed per request: an accepted link decided after the latest verdict, or a linked document version processed after it. Only for criteria with a verdict. Never queues an evaluation (cost and AI-3 stay with people) |
| Outcome edits (slice 5) | Statement for PEOs; statement and target (1-100) for PLOs and CLOs. Codes, Bloom, mapping not editable (they key history and rules). CLO edits are locked while its course file is approved (the report quotes CLO targets); PEO/PLO edits are not locked by course files. Rules R1-R9 untouched |
| Course file reopen (slice 5) | Approve right plus course scope; note 3-1000 characters shown on the file; report returns to drafted (or empty) and needs a new approval; audit stores the note length, not the note. Only the last reopening is kept on the row |
| KPI edit and retire (slice 5) | Code and unit fixed once created (values depend on them). Retire keeps history, refuses new values (409 `kpi_retired`), hides from lists and "mine"; restore undoes it. Name changes audited as changed, without text |
| Action owners (slice 5) | `owner_id` optional; the account's name becomes `owner_name` (label kept if the account is deleted, `ON DELETE SET NULL`). Reminder window 7 days including overdue, once per due date (`reminded_for`), reset on reassign or new due date; skipped for inactive accounts and when `auditDue` is off. Suspended accounts are not offered |
| Term dates (slice 5) | A separate `academic_terms` table matched to `courses.term` by exact name (no foreign key, terms are free text in imports). Undated terms sort last by name. Administer right; university-wide |
| CSP (slice 6) | Nonce per request in `proxy.ts` with `'strict-dynamic'`; styles keep `'unsafe-inline'` (style attributes); prefetches and static files skip the proxy; API routes get a deny-all policy from `next.config.mjs` |
| Container hardening (slice 6) | `no-new-privileges` and `cap_drop: ALL` everywhere; add back only what a service needs (Caddy `NET_BIND_SERVICE`; Postgres `CHOWN DAC_OVERRIDE FOWNER SETGID SETUID`). Proof is a full restore, repeated on the VM after the first deploy |
| Logo (slice 6) | One `BrandMark` component drawing the owner's polygon in `currentColor`, so the black and white files are the same mark in light and dark themes |
| Risk levels (slice 7) | Score = likelihood × impact, each 1-5; fixed bands low 1-4, medium 5-9, high 10-14, critical 15-25, computed (not stored) by the API and mirrored in `risks.ts`. No per-university matrix: the simplest rule that covers RSK-1 |
| Risk scope and record (slice 7) | Risks are university-wide (no programme scope), read by everyone, written with the Edit right, under the Audits page and plan feature `quality`. No delete: a closed risk stays (the app role has no `DELETE` on `risks`). Codes R-001 upwards |
| Mock reviewer (slice 7) | Rule-based, no AI, computed per request and not stored or audited. Ten rules; severity major (not met, no evidence), minor (partly met, expired evidence, no narrative), observation (the rest). A criterion takes its most serious question; ready = no major. The API returns rule codes and the screen words them, so both languages stay in the dictionaries |
| Strategy (slice 7) | Built last, after slice 8, once every other check passed. One level: strategic goals (G-01) with owner, optional period and status (active, achieved, dropped), linked directly to existing KPIs; progress = linked KPIs on target with their latest value out of those measured, computed per read. In the Governance page and gate, Edit right, university-wide, never deleted. Objectives, initiatives, yearly review and plan approval left out (no owner decision on who approves a plan) |
| Demo seed scope | Seeding users for every role, with scope, is done in slice 8 (local walkthrough), not slice 1 |
| Walkthrough accounts (slice 8) | `<role>@<slug>.example.edu`, one per role per demo university; scope: Dean → College of Computing (sample) holding BSCS, Coordinator → BSCS, Faculty → CS101 instructor. A separate command, not part of `seed-demo`, and refused unless `PUBLIC_URL` is localhost and real data is off (predictable addresses). Migrate gets `PUBLIC_URL`, so the guard sees the real address on the VM |
| Local scripts (slice 8) | One PowerShell script with subcommands rather than many files; a new `.env` gets random secrets that are never printed; `reset` asks for RESET; the outbox listing shows no bodies, links only on request for one address; `code` computes TOTP locally from a pasted key (RFC 6238 vectors checked) and stores nothing |
| Gemini locally (slice 8) | A compose override mounting the gcloud ADC file read-only into the worker; off by default, documented only (paid, rule 3.2.7) |
| SSO label (2026-12-12) | Owner: the pricing page and plans.md list SSO as available, no longer "coming"; still no provider named, and each customer's real provider is tested once, supervised, before go-live |
| Insights (2026-12-12) | Owner asked for the dashboard AI insights digest. Built as ten rule-based signals computed per request (nothing stored, no accept/dismiss state: a signal disappears when the records are fixed), each naming up to five record codes; the AI digest is optional (feature `ai`), written by the worker only from those signals with the course-report number check, never stored, sharing the assistant's rate limit; not audited (read-only) |


## HR to education mapping
| Before | Now |
|---|---|
| CV | Evidence document, course file |
| Client rubric | Accreditation criteria |
| Candidate verdict | Criterion verdict |
| Recruiter review | QA reviewer decision |
| hr.demo | eqms.demo (proposed) |

## Facts
- GCP trial: $300, 90 days, started about 1-3 November 2026, so it ends around the turn of January/February 2027 (exact date to be recorded)

- Phase 2 memory, workstation, demo provider, peak: caddy 28, web 95, api 77, worker 40, db 178 MiB (2026-12-03)
- The workstation also runs Docker stacks named recruitment-* and zr-platform-*. They come from the HR agent repo `D:/zircomium/agents/recruitment-screening`, its own git repo; never run git there from EQMS.

## Open questions
- VM size for two agents on zr-demo: limits add up to about 4.7 GB on a 4 GB VM (architecture 2.10 says 8 GB before a second agent)
- Owner approvals pending: Cloud Monitoring uptime check; off-VM backup copy (before real data); independent penetration test (before real data)
- Confirm demo subdomain
- First framework and pilot university
- Official logo and accent color
- Vertex AI project: `zircomium-demo` does not exist; `supple-rex-504220-a3` has billing off and no Vertex AI API; `gen-lang-client-*` projects are AI Studio (excluded by rule 3.2.3). Owner to create or enable one (deploy/vm/README.md, AI evaluation)
- Gemini models available in me-central1 (extract, evaluate, 768-dimension embedding)
- SSO real-provider test (Entra or Google) with the first SSO customer before go-live; legal question 12 (identity-provider data)
- Legal: names typed into minutes and the public transparency page (`docs/pilot/legal-questions.md`, questions 10 and 11)
- Settings: access expiry does not delete data automatically (documented gap in `docs/features/settings.md`; legal question 4 now says so)

## Log
| Date | Done | Next |
|---|---|---|
| 2026-12-03 | Features, v0 prompts, six docs aligned to GCP plan | v0 Prompt 1 |
| 2026-12-03 | Frontend gaps fixed, structure sorted, phase 0 and 1 UI done, Playwright suite green, docs/features added | Backend: auth, evidence storage, OCR, Gemini verdicts, tenant isolation tests |
| 2026-12-03 | Phase 2 backend foundation: api, worker, Compose stack, RLS, demo AI provider, memory measured | Phase 3 sign-in and tenancy |
| 2026-12-03 | Phase 3: email-link sign-in, sessions, CSRF, eqms_auth role, users and audit API, admin screen live, verify page, user menu; HR agent auth adapted (not renamed) | Phase 4 evidence storage and OCR; phase 6 move to zr-platform |
| 2026-12-03 | Phase 4: evidence upload, versions, deletion, worker parsing and OCR (Arabic and English), identifier stripping, framework import, live evidence screen; exit test passed | Phase 5 AI evaluation |
| 2026-12-03 | Phase 5: GeminiProvider, embeddings, analysis and tag suggestions, evaluation with quote check, verdicts and reviews, live accreditation and review screens, usage endpoint, evaluation set (demo report), stack AI check passed | Owner: Vertex AI project; then Gemini evaluation run and results; phase 6 |
| 2026-12-04 | Phase 6: data deletion (person and university), backups and restore, monitor with alerts, expiry reminders, mail test, release and rollback, shared-platform layout, acceptance script; all 7 acceptance items pass locally in both layouts; phase 5 pushed to GitHub (SHA-256 repo) | Owner: deploy to the VM and run acceptance with real SMTP; Vertex AI; then phase 7 |
| 2026-12-04 | Phase 6 fixes on branch `phase-6-fixes`: analytics 404s, admin 403s, stale-tab sessions, settings save that stored nothing, Arabic brand typo, evidence empty-state copy; new crawl and API probe checks. Rule from now on: never push to main; one branch per phase | Owner: review and merge `phase-6` and `phase-6-fixes`; deploy to the VM |
| 2026-12-04 | Removed all frontend sample data: empty services and store, empty states, live-only accreditation, real clock, programme typed on upload; e2e reworked (135 tests) and stack checks pass | Owner: deploy to the VM; Vertex AI; then phase 7 |
| 2026-12-04 | Phase 7 on branch `phase-7`: programmes, outcomes, mapping, marks import with pseudonymised IDs, attainment R1-R9 with a hand-worked example, course files with checklist, report, approval lock and print export; live screens; stack outcomes check and crawl pass | QA expert signs `docs/evaluation/attainment-worked-example.md`; owner merges branches; deploy to the VM |
| 2026-12-04 | Quick sign-in for local testing (`DEV_SIGN_IN`, localhost only); stack auth check deletes its invitee; 11 leftover invitees removed | Phase 8 |
| 2026-12-05 | Phase 8 on branch `phase-8`: self-study, surveys (en, ar, ur, public link), KPIs with targets and trends, role dashboard cards, audits, findings, corrective actions with evidence and verified closing; RSK-1 deferred; exit test passed (`stack-loop-check.mjs`) | Owner merges branches; deploy to the VM; Vertex AI; then phase 9 |
| 2026-12-06 | Phase 9 on branch `phase-9`: reviewer and university access expiry with reminders and banners, real-data gate (installation flag, operator-recorded written approval, synthetic-data banners), security review with fixes (CSP, dependency, log redaction, route-security test), pilot checklist, approval form and legal questions; stack pilot check passed | Owner: legal and residency review, DPA, pentest, Arabic AI-label check, signed approval; merge branches; then phase 10 |
| 2026-12-06 | Phase 10 slice 1 on branch `phase-10`: Super Admin console (link plus authenticator code), regulators by region with rule documents and framework versions, universities created and allocated in the console, frameworks switched on per university, university import removed, read-only Regulator page; migration 0010; stack regulators check and all earlier stack checks pass | Owner merges branches and uploads the regulators' official documents; phase 10 slice 2: plans and subscriptions |
| 2026-12-07 | Phase 10 slice 2 on branch `phase-10`: Basic, Pro and Enterprise plans enforced in API and worker, plan gates in pages, user and storage limits, Super Admin plan changes and invoices (draft, email, paid, void), Plan and billing tab, public pricing page without prices; migration 0011; all stack checks pass | Owner reviews plan contents and quotes; phase 10 slice 3: academics |
| 2026-12-07 | Phase 10 slice 3 on branch `phase-10`: academics with curriculum versions and ordered approval steps, question bank per CLO with review and approval, rubrics, faculty profiles per account with workload limits, early warnings from marks by pseudonymous code with ID lookup; migration 0012; stack academics check and all earlier stack checks pass | Owner: LMS sprint (attendance and activity feed early warnings); phase 10 slice 4: governance |
| 2026-12-07 | Docs synced with the code (drift in README, platform, legal questions, admin, app shell, settings, API contract); governance (slice 4) design proposed with owner's scope | Owner approves the governance design and its plan feature; then slice 4, then SSO when the owner says |
| 2026-12-08 | Notifications bell fed from the API (own commit); phase 10 slice 4 on branch `phase-10`: committees, minutes with actions, policy register with versions, decision log, vendors register, per-university public transparency page off by default; migration 0013; stack governance check and all earlier stack checks pass | Owner reviews and merges `phase-10`; SSO (slice 5) only when the owner says |
| 2026-12-08 | Slice 4 accepted; public-page leak test; legal question 4 and pilot docs corrected on deletion; merge plan for the owner; SSO design (`docs/features/sso.md`) | Owner merges branches in order and answers the SSO decisions; then build slice 5 |
| 2026-12-08 | SSO design approved in principle; owner answers and additions (network, key management, security addendum, docs) folded into `docs/features/sso.md`; merge approach agreed (owner fast-forwards main to phase-10) | Owner merges and approves defaults A-F; Claude runs the full checks on main and reports; then build slice 5 |
| 2026-12-08 | Phase 10 slice 5 on `phase-10`: encrypted secrets (O-7 closed, migration 0014), single sign-on backend (OIDC, verified-email linking, 8-hour sessions, outbound guard, migration 0015), Dex test stand-in with a VM guard, web UI (sign-in choice, refusal page, console card, admin tab, clear link), SSO stack check and probes, docs and security addendum; every check passes | Owner: `SECRET_ENCRYPTION_KEY` on the VM before deploying; fast-forward main to `phase-10`; then Claude runs the full checks on main; real-provider SSO test before an SSO customer goes live |
| 2026-12-09 | Phase 11 started on `phase-11` (row added to 4-phases.md). Slice 1 role scoping (AUTH-2): colleges, coordinator programmes, course instructors, scope checks in every programme-level area with one 404 rule, admin and outcomes screens, docs | Slice 2: privacy and input quality |
| 2026-12-09 | Phase 11 slice 2: name stripping for labels and signature blocks (en/ar) with a recall set, Arabic OCR best model measured and not adopted, Download my data, notification preferences on the server, daily purge of expired sign-ins, retention options documented | Slice 3: AI assistant and drafting |
| 2026-12-09 | Phase 11 slice 3 (AI-4): assistant drawer answering from the caller's own, in-scope evidence with checked quotes; AI suggestions for self-study sections and course narratives, never saved without a person; LISTEN/NOTIFY transport storing nothing but token counts; per-person rate limit; assistant evaluation set (en/ar); stack AI check extended | Slice 4: dashboard and reporting |
| 2026-12-09 | Phase 11 slice 4: live dashboard cards (readiness, deadlines, attainment trend, programme comparison), AI insights marked Planned; audit log filters and paging; server CSV exports (audited, formula-safe); invoice print page; stack reporting check | Slice 5: workflow completions |
| 2026-12-10 | Phase 11 slice 5: new-evidence flag, checklist evidence links and reopening, outcome statement and target edits, KPI edit and retire, action owners with reminder emails, term dates; migration 0018; outcomes and loop stack checks extended | Slice 6: hardening |
| 2026-12-11 | Phase 11 slice 6: nonce-based CSP (O-2), no-new-privileges and dropped capabilities (O-4) proven with a full restore drill, security addendum, zircomium logo | Slice 7: risk register, mock reviewer |
| 2026-12-11 | Phase 11 slice 7: risk register (RSK-1, migration 0019) with heatmap, owners and finding links; live rule-based mock reviewer (ACC-4); Delete my data relabels owned actions and risks; loop stack check extended | Slice 8: local walkthrough |
| 2026-12-12 | Phase 11 slice 7 completed with strategy (GOV-1, migration 0020). Slice 8: local test guide, Windows script, seed-walkthrough (six roles with scope in five universities), outbox reader, TOTP helper, Gemini ADC override, crawl as every role in Enterprise, Pro and Basic universities; every check green, gitleaks (4 known synthetic findings in history), pip-audit and pnpm audit clean, log scan clean | Owner: merge `phase-11`; walk through docs/LOCAL_TEST_GUIDE.md; then the pre-deploy steps |
