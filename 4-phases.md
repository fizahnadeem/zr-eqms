# 4. Phases

| # | Phase | Tasks | Exit test |
|---|---|---|---|
| 0 | Frontend core | v0 Prompt 1: design, shell, dashboard, accreditation, evidence, outcomes | Screens work on mock data |
| 1 | Frontend complete | v0 Prompt 2; fix dead buttons, RTL, mobile | All routes reviewed |
| 2 | Backend foundation | FastAPI, PostgreSQL, migrations, Docker Compose, Caddy, demo AI provider | Stack runs; memory measured |
| 3 | Sign-in and tenancy | Email links, roles, isolation, audit log | Isolation tests pass |
| 4 | Evidence and standards | Upload, parsing, OCR, queue, framework import | Arabic and English files processed |
| 5 | AI evaluation | GeminiProvider, extract, evaluate, quote check, review screen | Accuracy, speed and cost reported |
| 6 | Demo release | Email, deletion, backups, monitoring | Invite-only demo passes acceptance |
| 7 | Outcomes and course files | Mapping, marks, attainment, reports | QA expert confirms calculations |
| 8 | Quality operations | Self-study, surveys, KPIs, audits, actions | Closing-the-loop works end to end |
| 9 | Pilot readiness | Access expiry, security review, legal gate | Written approval for real data |
| 10 | Full product | Super Admin console with regulators by region (REG-1, built), plans and invoices (COM-1, built), academics (ACD-1, built), governance and vendors (GOV-1, built), SSO (AUTH-3, built; real-provider test before a customer goes live) | Ready for paying customers; each university works only under the regulators allocated to it |
| 11 | Pilot completion | Role scoping (AUTH-2), privacy and input quality, AI assistant and drafting (AI-4), live dashboard and reporting, workflow completions, hardening (O-2, O-4), risk register (RSK-1), mock reviewer (ACC-4), strategy (GOV-1 part), local test guide, dashboard insights and AI digest, approval workflows and report builder (GOV-1), Moodle connector with LMS signals in early warnings | The full localhost walkthrough (slice 8, `docs/LOCAL_TEST_GUIDE.md`) passes as every role |

## Demo scope
Phases 0 to 6. Everything else can show as clearly labeled sample screens.

## Demo acceptance
- HTTPS works and unknown hosts are refused
- Synthetic documents are evaluated with verified quotes
- 10 parallel AI requests handled
- No out-of-memory stops
- Sign-in email arrives
- Restore and full deletion proven
- No document text in logs
