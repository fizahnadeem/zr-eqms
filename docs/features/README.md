# Feature documents

One file per feature (rule 3.8 in `3-rules.md`). Start from `_TEMPLATE.md`.

A feature's file is written when its frontend is built and completed when its backend is built. A feature is not "done" until its file covers both, with tests listed.

| Feature | File | Requirement IDs | Frontend | Backend |
|---|---|---|---|---|
| Platform foundation | [platform.md](platform.md) | NFR security, audit, backups, monitoring | Health route | Built (phases 2 and 6) |
| Sign-in and roles | [auth-and-roles.md](auth-and-roles.md) | AUTH-1, AUTH-2 | Built | Built (phase 3) |
| App shell and i18n | [app-shell.md](app-shell.md) | NFR 1.5 | Built | n/a |
| Dashboard | [dashboard.md](dashboard.md) | KPI-1 (part) | Built | All cards live (phases 8 and 11), insights and AI digest |
| Accreditation and criterion review | [accreditation.md](accreditation.md) | ACC-1 to ACC-4, AI-2, AI-3 | Built | Mock reviewer live (phase 11); import (phase 4), AI evaluation and review (phase 5), self-study (phase 8) built |
| Evidence library | [evidence.md](evidence.md) | EVD-1, EVD-2, EVD-3, AI-1, AI-3 | Built | Built (phases 4 to 6) |
| AI evaluation pipeline | [ai-evaluation.md](ai-evaluation.md) | AI-1, AI-2, AI-3, rule 3.5 | In accreditation and evidence | Built (phase 5); Gemini awaiting a Vertex AI project |
| Outcomes (OBE) | [outcomes.md](outcomes.md) | OBE-1, OBE-2 | Built | Built (phase 7); QA expert sign-off pending |
| Course files | [course-files.md](course-files.md) | CRS-1 | Built | Built (phase 7) |
| Surveys | [surveys.md](surveys.md) | SUR-1 | Built | Built (phase 8) |
| KPIs | [kpis.md](kpis.md) | KPI-1 | Built | Built (phase 8) |
| Audits and actions | [audits.md](audits.md) | AUD-1, RSK-1 | Built | Built (phase 8); risk register (phase 11) |
| Academics | [academics.md](academics.md) | ACD-1 | Built | Built (phase 10); attendance and LMS signals wait for the LMS |
| Governance and transparency | [governance.md](governance.md) | GOV-1 | Built (regulator-layout reports planned) | Built (phase 10, slice 4); strategy, workflows (phase 11) |
| Report builder | [reports.md](reports.md) | GOV-1 (report builder) | Built | Built (phase 11, slice 9) |
| Moodle connector and LMS signals | [moodle-integration.md](moodle-integration.md) | OBE-2, ACD-1 | Built (phase 11, slice 10) | Built (phase 11, slice 10); tested against a fake Moodle, a real site still to connect |
| Vendors | [vendors.md](vendors.md) | GOV-1 (part) | Built | Built (phase 10, slice 4) |
| Administration and audit log | [admin.md](admin.md) | AUTH-2, NFR audit | Built | Built (phase 3) |
| Settings and data deletion | [settings.md](settings.md) | EVD-3 | Built | Built (phase 6) |
| Regulators by region (Super Admin console) | [regulators.md](regulators.md) | REG-1, COM-1 (Super Admin part) | Built | Built (phase 10) |
| Plans and invoices | [plans.md](plans.md) | COM-1 | Built | Built (phase 10); no online payment |
| Single sign-on | [sso.md](sso.md) | AUTH-3 | Built | Built (phase 10, slice 5), tested against a local stand-in (Dex); listed as available (owner decision 2026-12-12); a real-provider test with the first customer is still needed before it goes live |
| Pilot readiness | [pilot.md](pilot.md) | 1.6 data rules, AUTH-2 (reviewer expiry) | Built | Built (phase 9); real data awaits the owner steps in `docs/pilot/README.md` |
| AI assistant and drafting | [assistant.md](assistant.md) | AI-4 | Built (phase 11): drawer, self-study and course-report suggestions | Built (phase 11); Gemini not measured yet |
