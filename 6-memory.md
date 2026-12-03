# 6. Memory
Update after every session.

## Status (2026-12-03)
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
- Feature backends built: platform, sign-in and roles, administration, evidence, framework import, accreditation status and review, AI evaluation. Others still use the client store.
- Next: owner sets up Vertex AI, then run the evaluation set with `--provider gemini` and record the results; then phase 6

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
| Demo mode | Without `AUTH_REQUIRED=true` or an API, the app opens the sample workspace with the demo role switcher; Playwright runs this way |
| Job queue | PostgreSQL `jobs` table with SKIP LOCKED; worker concurrency 10 |
| Images | Built with `docker build`; Compose bake asked for an extra filesystem permission on this workstation |
| Gemini SDK | google-genai (3.7.0 locked) in Vertex mode with Application Default Credentials; it uses `httpx2`, not httpx. SDK retries off; our own backoff on 429, 5xx and timeouts |
| Verdict and review | A verdict is the AI's suggestion (stored after the quote check); a criterion's status comes only from the latest human review, "unclear" until then (rule 3.2.8). Reviews outlive deleted verdicts |
| Worker job rights | The worker's "claim any job" policy became separate SELECT and UPDATE policies, so it can INSERT jobs only for its current university |
| Embeddings | 768 dimensions, stored with the model name; vectors from another model are re-made on demand, never compared. Exact cosine search for now |
| Evaluation set | `worker/worker/evalset` (24 evaluate, 6 extract synthetic cases, en/ar/mixed); re-run on every model change, Arabic checked separately |
| Mock date | 2026-12-03 via `frontend/lib/clock.ts` so sample expiry and deadlines stay stable |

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
- Confirm demo subdomain
- First framework and pilot university
- Official logo and accent color
- Vertex AI project: `zircomium-demo` does not exist; `supple-rex-504220-a3` has billing off and no Vertex AI API; `gen-lang-client-*` projects are AI Studio (excluded by rule 3.2.3). Owner to create or enable one (deploy/vm/README.md, AI evaluation)
- Gemini models available in me-central1 (extract, evaluate, 768-dimension embedding)

## Log
| Date | Done | Next |
|---|---|---|
| 2026-12-03 | Features, v0 prompts, six docs aligned to GCP plan | v0 Prompt 1 |
| 2026-12-03 | Frontend gaps fixed, structure sorted, phase 0 and 1 UI done, Playwright suite green, docs/features added | Backend: auth, evidence storage, OCR, Gemini verdicts, tenant isolation tests |
| 2026-12-03 | Phase 2 backend foundation: api, worker, Compose stack, RLS, demo AI provider, memory measured | Phase 3 sign-in and tenancy |
| 2026-12-03 | Phase 3: email-link sign-in, sessions, CSRF, eqms_auth role, users and audit API, admin screen live, verify page, user menu; HR agent auth adapted (not renamed) | Phase 4 evidence storage and OCR; phase 6 move to zr-platform |
| 2026-12-03 | Phase 4: evidence upload, versions, deletion, worker parsing and OCR (Arabic and English), identifier stripping, framework import, live evidence screen; exit test passed | Phase 5 AI evaluation |
| 2026-12-03 | Phase 5: GeminiProvider, embeddings, analysis and tag suggestions, evaluation with quote check, verdicts and reviews, live accreditation and review screens, usage endpoint, evaluation set (demo report), stack AI check passed | Owner: Vertex AI project; then Gemini evaluation run and results; phase 6 |
