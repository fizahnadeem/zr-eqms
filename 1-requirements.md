# 1. Requirements

## 1.1 Product
**zircomium EQMS** is an AI-powered Education Quality Management System for universities in Pakistan and the GCC, sold by subscription. It reads institutional documents (PDF, DOCX, scanned images; English and Arabic), checks them against accreditation criteria, records the evidence behind every AI judgement, and never finalises a judgement without human review.

First release: invite-only demo using synthetic data.

## 1.2 Goals
- Keep universities accreditation-ready all year
- Enter data once, reuse it in every report
- Make every AI claim traceable to a source

## 1.3 Users
| Role | Main needs | Access |
|---|---|---|
| QA Director | Readiness, gaps, reports | Whole university |
| Dean | College performance, approvals | Own college |
| Program Coordinator | Outcomes, course files, self-study | Own programs |
| Faculty | Upload evidence and marks | Own courses |
| External Reviewer | Read evidence | Read-only, time-limited |
| University Admin | Users, roles, settings | Own university |
| zircomium Super Admin | Tenants, plans, support, regulators and their rules (REG-1) | Platform; no university content by default |
| Student, alumni, employer | Answer surveys | Public survey link |

## 1.4 Functional requirements
Priority: P1 demo, P2 pilot, P3 later.

| ID | Requirement | Accepted when | P |
|---|---|---|---|
| AUTH-1 | Invite-only sign-in by emailed link | Link expires and works once | P1 |
| AUTH-2 | Roles, permissions, tenant isolation | No cross-university access in tests | P1 |
| AUTH-3 | SSO (OpenID Connect; Microsoft Entra ID and Google documented) | University identity provider works. Built in phase 10 and tested against a stand-in provider; accepted after one sign-in against a customer's real provider | P3 |
| ACC-1 | Frameworks and standards tree (HEC PSG-2023, NCAAA first; UAE CAA, Oman, Qatar, ABET, AACSB later) | Standards can be imported and versioned | P1 |
| ACC-2 | Gap analysis | Each criterion shows met, partly met, unclear or missing | P1 |
| ACC-3 | Self-study editor | Sections cite evidence; approval flow | P2 |
| ACC-4 | Mock reviewer | Questions refer to actual weaknesses | P3 (live since phase 11, slice 7: rule-based questions from decisions, evidence, expiry and the self-study; docs/features/accreditation.md) |
| EVD-1 | Upload PDF, DOCX, scans | Arabic and English text extracted | P1 |
| EVD-2 | Reuse, versions, expiry | One file links to many criteria | P1 |
| EVD-3 | Delete my data | Gone everywhere, backups included, within 7 days | P1 |
| AI-1 | Extract structured information | Valid structured output | P1 |
| AI-2 | Evaluate evidence per criterion | Verdict with exact quote; quote verified in source | P1 |
| AI-3 | Human review | Accept, change or reject; recorded in audit trail | P1 |
| AI-4 | Drafting and assistant | Answers cite sources | P2 |
| OBE-1 | PEO, PLO, CLO mapping | Matrix with weights | P2 |
| OBE-2 | Marks import and attainment | Matches a hand-checked sample | P2 |
| CRS-1 | Course files and reports | Completeness checklist and export | P2 |
| SUR-1 | Surveys in English, Arabic, Urdu | Mobile response and analysis | P2 |
| KPI-1 | KPI library, targets, trends | Dashboard per role | P2 |
| AUD-1 | Audits, findings, actions | Closing-the-loop history visible | P2 |
| RSK-1 | Risk register | Heatmap and owners | P3 (built in phase 11, slice 7: likelihood × impact, owners, heatmap, finding links; docs/features/audits.md) |
| ACD-1 | Curriculum, question bank, faculty profiles, early warnings | Linked to outcomes and reports (built in phase 10 on the programmes, courses and CLOs of OBE-1; early warnings from marks, attendance and Moodle activity (phase 11, slice 10); `docs/features/academics.md`) | P3 |
| GOV-1 | Committees, policies, strategy, workflows, report builder | Actions tracked (committees, minutes with actions, policy register, decision log, vendors and the public transparency page built in phase 10, `docs/features/governance.md` and `docs/features/vendors.md`; strategy built in phase 11 as goals measured by KPIs; configurable workflows and the report builder built in phase 11, slice 9; regulator-layout PDF reports planned) | P3 |
| COM-1 | Landing, pricing, plans, invoices, super admin | Plans control features (built in phase 10: Basic, Pro, Enterprise; invoices by email, no online payment; `docs/features/plans.md`) | P3 |
| REG-1 | Regulators by region: the Super Admin keeps a catalogue of regulators (Pakistan HEC, Saudi NCAAA, UAE CAA, UK OfS and QAA, Ofqual, US institutional accreditors, ABET, AACSB, Oman OAAAQA, Qatar NCQAA) with their frameworks and rule documents, and allocates each university one primary regulator plus optional extras; changes are requested by email to info@zircomium.com, not in the app | A university sees and uses only the frameworks and rule documents of the regulators allocated to it; it cannot import or switch frameworks itself; tested across universities | P3 (phase 10, built) |

## 1.5 Non-functional requirements
- English and Arabic with full RTL; Urdu for surveys
- WCAG AA; works from 360px width
- Fits within 4 GB RAM in the demo environment
- Service restorable within 4 hours; at most 24 hours of data lost (targets)
- Backups kept at most 3 days; deletion promise 7 days
- Logs never contain document text or personal data
- Every change and approval is audited

## 1.6 Data rules
Synthetic data only in the demo. Before real data: legal and residency review, signed data-processing agreement, working deletion and access expiry, security review, human check of AI labels including an Arabic reader.

## 1.7 Out of scope
An LMS of our own, native mobile apps, online payments. (Changed 2026-12-12, owner decision: the EQMS connects to the university's Moodle for marks by CLO, last access and attendance, `docs/features/moodle-integration.md`; it does not become an LMS.)
