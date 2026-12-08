# Regulators by region

| | |
|---|---|
| Requirement IDs | REG-1; builds on ACC-1 (frameworks) and COM-1 (super admin) |
| Phase | Frontend: phase 10 · Backend: phase 10 |
| Status | Frontend: built (Super Admin console at `/platform`, read-only Regulator page) · Backend: built (migration 0010) |
| Owner roles | The zircomium Super Admin (the platform owner) keeps the regulators and allocates them. University users only see and use what their university was allocated. |

## Purpose
Before phase 10 each university's administrator imported frameworks into their own workspace, and any university
could use any framework. Now the platform owner decides which regulatory system each university follows. A
Pakistani university works under HEC, a Saudi one under NCAAA, and neither can pick another system for itself.
The owner also keeps each regulator's rule documents, so every university under that regulator reads the same
official rules.

## Catalogue (owner decision: all of them)
Seeded from `api/app/seed/regulators.json` by `seed-demo` (16 regulators). The Super Admin adds more in the console.

| Region | Regulator (code) | Scope | Framework in the seed | Demo university |
|---|---|---|---|---|
| Pakistan | Higher Education Commission, HEC (`pk-hec`) | institutions and programmes | HEC PSG-2023 (sample) | Al Noor University (`demo`), with ABET and AACSB as extras |
| Saudi Arabia | NCAAA, part of ETEC (`sa-ncaaa`) | institutions and programmes | NCAAA standards (sample) | Al Rawdah University (`demo-ksa`) |
| United Arab Emirates | Commission for Academic Accreditation, CAA (`ae-caa`) | institutions and programmes | CAA standards (sample) | Al Waha University (`demo-uae`) |
| United Kingdom | Office for Students, OfS (`uk-ofs`); QAA (`uk-qaa`) | universities in England; UK Quality Code | none yet | Britt's University (`demo-uk`): OfS primary, QAA extra |
| United Kingdom | Ofqual (`uk-ofqual`) | qualifications at colleges and awarding bodies | none yet | allocated only where it applies |
| United States | MSCHE, HLC, SACSCOC, WSCUC, NECHE, NWCCU (`us-…`) | institutions | none yet | Lakeside State University (`demo-us`): MSCHE primary, ABET extra |
| International (US) | ABET (`abet`) | engineering and computing programmes | ABET criteria (sample) | as an extra |
| International (US) | AACSB (`aacsb`) | business schools | AACSB standards (sample) | as an extra |
| Oman | OAAAQA (`om-oaaaqa`) | institutions and programmes | none yet | none |
| Qatar | NCQAA (`qa-ncqaa`; Law No. 31 of 2020) | institutions and programmes | none yet | none |

The seed's five frameworks are short samples. Each regulator's complete framework is imported from its official
documents, which the owner uploads as rule documents. The full text of a standard is never written from memory.

Notes to confirm with a QA expert as the catalogue is filled in:
- **UK.** Ofqual regulates school and vocational qualifications and their awarding bodies, not universities.
  Universities in England are regulated by the OfS, with the QAA's UK Quality Code as the reference. Scotland,
  Wales and Northern Ireland have their own arrangements, to be added when needed.
- **US.** There is no single national regulator. Institutions are accredited by one of the recognised
  accreditors, and programmes by bodies such as ABET or AACSB. The owner allocates the right one.

All names here are public bodies. The demo universities are synthetic (requirement 1.6).

## User flows
1. **Sign-in.** The Super Admin opens `/platform/sign-in`, outside any university, and asks for a link. The
   emailed link (`/platform/sign-in/verify#token=…`) asks for the 6-digit code from an authenticator app. A wrong
   code uses the link up, and a code cannot be used twice. The session is its own cookie (`__Host-eqms_platform`,
   SameSite=Strict, 12 hours at most) and has nothing to do with any university session.
2. **Universities** (`/platform/universities`). Every university, its regulators (primary marked), status and
   access end. **Add university** takes the name, a short name (slug), the primary regulator and the first
   administrator's name and email. The university starts with that regulator's newest framework versions
   switched on, and the administrator receives an invitation email.
3. **One university** (`/platform/universities/{id}`). Choose the primary regulator and tick any extra ones (for
   example ABET for engineering). Below, every framework version of the allocated regulators has a switch. The
   plan and invoices cards follow ([plans.md](plans.md)), then the **Single sign-on** card (phase 10, AUTH-3):
   provider, client, write-only secret, email domains, the discovery check, the redirect URI to register, and the
   Off, Optional and Required buttons. See [sso.md](sso.md).
4. **Regulators** (`/platform/regulators`). The catalogue, sorted by region, with counts of current rule
   documents, framework versions and universities. **Add regulator** takes a code, name, region, scope, website
   (https) and notes.
5. **One regulator** (`/platform/regulators/{id}`). Edit its details; **Upload document** (PDF or DOCX, 20 MB,
   with title, edition and language; optionally replacing a current document, which stays listed as replaced);
   **Import framework version** (the JSON format of ACC-1, described in [accreditation.md](accreditation.md)).
6. **Activity** (`/platform/activity`). Super Admin sign-ins and catalogue changes, newest first. Changes to a
   university are written to that university's own audit log, where its administrators see them.
7. **Inside a university.** Accreditation, criterion review, evidence links and self-study see only the switched-on
   frameworks. The **Regulator** page (`/regulator`, every role) lists the university's regulators, their rule
   documents (download) and framework versions, read-only, and says "To report an issue or ask for a change, email
   info@zircomium.com". There is no in-app request (owner decision). University administrators can no longer
   import frameworks: `POST /v1/frameworks` is gone (405).

## Changes and what is kept
- Switching a framework version off, or removing the regulator it belongs to, **hides** the university's copy
  (`frameworks.active = false`, criteria likewise). Its reviews, evidence links and self-study sections stay in
  the database and come back unchanged when the version is switched on again. While it is off, nobody at the
  university sees them; links from evidence to its criteria are left out of evidence pages. (The plan said
  "read-only"; hiding was chosen so a university never works against a version it no longer follows.)
- Switching on copies the regulator's version into the university's `frameworks` and `criteria`, or re-activates
  the earlier copy. A copy imported before phase 10 with the same code and version is adopted, so its reviews
  carry over.
- Every change is audited.

## Backend
- **Super Admin accounts**: `platform_admins` (email, name, authenticator key, `last_totp_step`),
  `platform_login_tokens` (hashed, single use, 15 minutes), `platform_sessions` (hashed token, CSRF token). Only
  the `eqms_auth` role can read them. Created by the operator: `python -m app.cli add-platform-admin EMAIL NAME`
  prints the authenticator key once, to the operator's terminal (`--reset-code` issues a new one).
- **Catalogue** (no `university_id`): `regulators`, `regulator_documents` (stored file, sha256, edition,
  language, `superseded_at`), `framework_templates` and `criterion_templates`.
- **Per university**: `university_regulators` (allocation; one primary, enforced by a partial unique index) and
  `frameworks.template_id` / `frameworks.active` / `criteria.active`.
- **Row-level security.** Console requests run as `eqms_app` with `app.platform = 'on'`. The catalogue tables
  allow everything to such sessions (`platform_all`) and, to a university session, only the rows of its own
  allocated regulators (`allocated_reads`). A restrictive policy (`in_use`) on `frameworks` and `criteria` hides
  inactive rows from every university session, so no query can reach a switched-off version.
- **Endpoints**: `/v1/platform/auth/*` (link, verify, me, csrf, logout) and `/v1/platform/*` (regulators,
  documents, framework import, universities, allocation, framework switches, activity), each needing the console
  session and, for writes, its CSRF token. University sessions get 401 there. Inside a university:
  `GET /v1/regulator` and `GET /v1/regulator/documents/{id}/file`. Details in [API_CONTRACT](../API_CONTRACT.md).
- **Operator commands**: `import-framework FILE --regulator CODE` (a framework version for a regulator, then
  switched on in the console), `add-platform-admin`. `seed-demo` loads the catalogue and the five demo
  universities.
- **Audit actions**: `platformSignedIn`, `platformSignedOut`, `regulatorAdded`, `regulatorUpdated`,
  `regulatorDocumentAdded`, `frameworkTemplateImported` (no university), and `universityCreated`,
  `regulatorAllocated`, `regulatorRemoved`, `frameworkActivated`, `frameworkDeactivated` (in the university's log).
- Rule documents are not text-extracted or embedded yet (see "AI behaviour").

## AI behaviour (later option)
Rule documents could become sources the AI cites ("HEC PSG-2023, section 4.2 says …") when it explains a verdict.
The quote check and the human review step (AI-3) stay. This is optional and not part of REG-1.

## Data and privacy
Rule documents are public regulatory texts, not personal data. Check each document's terms of reuse before
uploading it. Allocation and audit entries hold no personal data beyond the Super Admin's name, shown as
"{name} (zircomium)". The Super Admin console shows no university content (evidence, reviews, people) beyond the
university's name, status and allocation.

## Tests
- Backend (`api/tests/test_regulators.py`): RFC 6238 test vector and single use of a code; Super Admin sign-in
  needs link and code, a wrong code uses the link up, university sessions are refused by the console;
  allocation flow (a university sees only its regulators' documents and frameworks; another regulator's document
  is 404, also to other universities; a framework of an unallocated regulator cannot be switched on; removing a
  regulator hides its frameworks and switching back on restores the same copy, so its reviews come back with it);
  slug validation. `test_route_security.py` checks every console route needs the console session and CSRF.
  Evidence, evaluation and quality tests get frameworks through the Super Admin path.
- End to end (`frontend/tests/e2e/platform.spec.ts`): console pages need a console session; link request; code
  entry and redemption; a used link; a missing link. `/regulator` and `/platform/sign-in` are in the
  accessibility (English and Arabic) and route checks.
- Stack (`frontend/scripts/stack-regulators-check.mjs`): a throwaway Super Admin signs in with link and code;
  adds a regulator, uploads a document, imports a framework; creates a university; its administrator sees only
  that regulator, downloads the document and has the framework; switching off hides it; an extra regulator
  appears; the console API refuses the university session; audit and activity record it; everything is deleted.

## Owner decisions (2026-12-06)
- A university has one primary regulator and may have extra ones, for programme accreditors.
- Universities cannot request a change in the app. They email info@zircomium.com to report an issue or ask for
  a change, and the Super Admin makes the change in the console.
- Every regulator in the catalogue above goes in. Full frameworks come from the official documents the owner
  uploads.
