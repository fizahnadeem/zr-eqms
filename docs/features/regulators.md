# Regulators by region (plan)

| | |
|---|---|
| Requirement IDs | REG-1; builds on ACC-1 (frameworks) and COM-1 (super admin) |
| Phase | Frontend: phase 10 · Backend: phase 10 |
| Status | Frontend: not built · Backend: not built. This page is the plan; it becomes the feature doc when built (rule 3.8) |
| Owner roles | The zircomium Super Admin (the platform owner) keeps the regulators and allocates them. University users only see and use what their university was allocated. |

## Purpose
Today each university's administrator imports frameworks into their own workspace, and any university can use any
framework. In the full product the platform owner decides which regulatory system each university follows. A
Pakistani university works under HEC, a Saudi one under NCAAA, and neither can pick another system for itself.
The owner also keeps each regulator's rule documents, so every university under that regulator reads the same
official rules.

## Catalogue for phase 10 (owner decision: all of them)

| Region | Regulator | Scope | Frameworks | Demo university |
|---|---|---|---|---|
| Pakistan | Higher Education Commission (HEC) | institution and programme | HEC PSG-2023 (sample in the seed) | Al Noor University |
| Saudi Arabia | NCAAA (part of ETEC) | institution and programme | NCAAA standards (sample in the seed) | a Saudi university |
| United Arab Emirates | Commission for Academic Accreditation (CAA), Ministry of Higher Education | institution and programme | CAA standards (sample in the seed) | an Emirati university |
| United Kingdom | Office for Students (OfS) and QAA | institution | OfS conditions of registration, UK Quality Code | Britt's University |
| United Kingdom | Ofqual | qualifications at colleges and awarding bodies | Ofqual conditions | allocated only where it applies |
| United States | Institutional accreditors: MSCHE, HLC, SACSCOC, WSCUC, NECHE, NWCCU | institution | each accreditor's standards | an American university (one of them) |
| United States, international | ABET | engineering and computing programmes | ABET criteria (sample in the seed) | as an extra |
| United States, international | AACSB | business schools | AACSB standards (sample in the seed) | as an extra |
| Oman | Oman Authority for Academic Accreditation and Quality Assurance of Education (OAAAQA) | institution and programme | OAAAQA standards | none in the demo |
| Qatar | National Commission for Qualifications and Academic Accreditation (NCQAA, Law No. 31 of 2020); licensing by the Ministry of Education and Higher Education | institution and programme | NCQAA institutional standards (five standards), programme standards, Qatar NQF | none in the demo |

The full set of regulators goes into the catalogue. The seed's five frameworks are short samples. Each
regulator's complete framework is imported from its official documents, which the owner uploads as rule
documents. The full text of a standard is never written from memory.

Notes to confirm with a QA expert when the catalogue is filled in:
- **UK.** Ofqual regulates school and vocational qualifications and their awarding bodies, not universities.
  Universities in England are regulated by the OfS, with the QAA's UK Quality Code as the reference. Scotland,
  Wales and Northern Ireland have their own arrangements, to be added when needed.
- **US.** There is no single national regulator. Institutions are accredited by one of the recognised
  accreditors above, and programmes by bodies such as ABET or AACSB. So the United States is a region with
  several regulators, and the owner allocates the right one.

All names here are public bodies. The demo universities stay synthetic (requirement 1.6).

## User flows (planned)
1. **Regulators.** The Super Admin opens the platform console (`/platform`, outside any university) and adds a
   regulator: region (country), name, short code, website, notes.
2. **Rule documents.** For a regulator, the Super Admin uploads its rule documents (PDF, DOCX; 20 MB each, as for
   evidence) with a title, edition or date, and language (English, Arabic, both). A new edition replaces the
   current one, and older editions stay listed.
3. **Frameworks.** The Super Admin imports a regulator's framework versions (the existing JSON format, ACC-1).
   The framework then belongs to the regulator, not to one university.
4. **Allocation.** On each university's page in the console, the Super Admin allocates one primary regulator
   (required) and any extra ones, for example ABET for an engineering programme or AACSB for a business school
   (owner decision). The Super Admin also chooses which framework versions are active.
5. **Inside a university.** Accreditation, criterion review and self-study list only the allocated frameworks.
   A "Regulator" page shows the regulators and their rule documents read-only, to every role. University
   administrators can no longer import frameworks. There is no in-app request for a change (owner decision).
   The Regulator page says: "To report an issue or ask for a change, email info@zircomium.com".
6. **Changes.** Allocating a new framework version, or removing a regulator, keeps the university's earlier
   reviews and self-study read-only under the old version, so nothing already approved is lost. Every change is
   audited, and the university's administrators see it in their audit log.

## Backend (planned)
- Super Admin accounts in their own table, outside every university. Email-link sign-in like other users plus
  a second factor. They need no university content to do this work (role rule in 1.3).
- Shared catalogue tables, with no `university_id`: `regulators`, `regulator_documents` (file, edition,
  language, text extracted by the worker), `framework_templates` and `criterion_templates` (the regulator's
  framework versions).
- Per university: `university_regulators` (allocation, primary flag) and the active framework versions. When a
  version is activated it is copied into the university's existing `frameworks` and `criteria` tables. Row-level
  security, embeddings and reviews then work as they do now.
- Enforcement in the API and the database: a university-side request can never import or activate a framework.
  Only frameworks from the university's allocated regulators are listed. A cross-university test proves that one
  university cannot read another regulator's frameworks or documents.
- Endpoints: `/v1/platform/...` for the Super Admin (regulators, documents, frameworks, universities,
  allocation), and `GET /v1/regulator` (the caller's regulators and documents, read-only) inside a university.
- Audit: `regulatorAdded`, `regulatorDocumentAdded`, `regulatorAllocated`, `regulatorRemoved`,
  `frameworkActivated`.

## AI behaviour (later option)
Rule documents could become sources the AI cites ("HEC PSG-2023, section 4.2 says …") when it explains a verdict.
The quote check and the human review step (AI-3) stay. This is optional and not part of REG-1's acceptance.

## Data and privacy
Rule documents are public regulatory texts, not personal data. Check each document's terms of reuse before
uploading it. Allocation and audit entries hold no personal data beyond the Super Admin's name.

## Tests (planned)
- Backend: allocation rules, a university limited to its regulators' frameworks, no framework import from
  inside a university, cross-university isolation for regulators and documents, Super Admin cannot open
  university content.
- End to end: the console flows, the read-only regulator page in English and Arabic.
- Stack: five synthetic universities, one per region, each seeing only its own regulator.

## Owner decisions (2026-12-06)
- A university has one primary regulator and may have extra ones, for programme accreditors.
- Universities cannot request a change in the app. They email info@zircomium.com to report an issue or ask for
  a change, and the Super Admin makes the change in the console.
- Every regulator in the catalogue above goes in. Full frameworks come from the official documents the owner
  uploads.
