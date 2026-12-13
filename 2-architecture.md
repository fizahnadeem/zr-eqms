# 2. Architecture

## 2.1 Overview
One Google Cloud VM in Doha runs Docker containers behind one public entry point. Everything else is private. The language model is Gemini on Vertex AI, reached with the VM's service account, so no API key is stored.

## 2.2 Environment
| Item | Value |
|---|---|
| Project | zircomium-demo |
| Region / zone | me-central1 / me-central1-c |
| VM | e2-medium, 2 vCPU, 4 GB RAM, 40 GB balanced disk, Ubuntu 24.04 LTS, 2 GB swap |
| Demo address | eqms.demo.zircomium.com (proposed) |
| DNS and email | Spaceship / Spacemail |
| Marketing site | Next.js on Vercel, separate |

## 2.3 Components
| Component | Job | Public | Memory limit |
|---|---|---|---|
| Caddy | HTTPS, host routing, security headers | Ports 80, 443 | 128 MB |
| web (Next.js) | Screens; adds proxy secret to API calls | Through Caddy | 384 MB |
| api (FastAPI) | Sign-in, business rules | No | 512 MB |
| worker | Queue, parsing, OCR (Tesseract ara, eng), Gemini calls | No | 1 GB |
| PostgreSQL + pgvector | Data, queue, embeddings | No | 768 MB |
| Vertex AI (Gemini) | Extraction, evaluation, drafting | Outbound only | - |
| SMTP | Sign-in emails, port 587 | Outbound only | - |

Memory limits are design estimates, to be measured.

## 2.4 Request flow
1. User opens the demo address; Caddy terminates HTTPS and refuses unknown hosts.
2. web forwards API calls with the shared secret; api rejects calls without it.
3. An upload creates a job in PostgreSQL.
4. worker parses or OCRs the file, removes personal identifiers, then calls Gemini.
5. Verdicts, quotes and audit trail are stored; a person reviews them.

## 2.5 AI pipeline
| Step | Detail |
|---|---|
| Extract | Document to structured fields; fast Flash-class model |
| Retrieve | Relevant passages from the same university only (pgvector) |
| Evaluate | Judge each criterion with exact quotes; Flash first, Pro only if quality requires |
| Verify | Quote must exist in the source, otherwise verdict becomes "unclear" |
| Review | Human decision is final |

- A GeminiProvider implements the LLMProvider interface using google-genai in Vertex mode
- Variables: LLM_PROVIDER, GCP_PROJECT_ID, GCP_LOCATION, VERTEX_MODEL_EXTRACT, VERTEX_MODEL_EVALUATE
- Generally available models only; temperature 0 and response schema for structured output
- Retry 429 and 5xx with backoff and jitter; one retry with a larger budget for truncated JSON
- Record token usage for successful and failed calls
- Location: me-central1 if the model is there; global endpoint acceptable for synthetic data only
- Alternative: a GroqProvider (`LLM_PROVIDER=groq`, `GROQ_API_KEY`) on Groq's OpenAI-compatible API, standard library only, strict JSON schema, key rotation on 429. No embeddings there (offline hashed vectors are used). Data leaves to the US, so synthetic data only until legal review
- Request-response logging off, data caching disabled, no search grounding

## 2.6 Code structure
    frontend/ app/, components/, features/<name>/, hooks/, lib/services/, lib/i18n/, lib/store/, tests/
    api/      routers/, services/, repositories/, models/, schemas/
    worker/   jobs/, parsing/, ocr/, llm/
    deploy/vm/
    docs/     API_CONTRACT.md, DATA_MODEL.md, features/<name>.md

## 2.7 Data
- One PostgreSQL instance; a database and user for this product
- university_id on every tenant table, enforced in repositories and row-level security
- Roles: eqms_owner owns the schema and runs migrations; eqms_app (api, tenant data), eqms_auth (api, sign-in only: the one role that finds a user by email across universities) and eqms_worker (worker) own nothing, so row-level security always applies to them
- Entities: University, Campus, Department, User, Role, Program, Course, Outcome, Mapping, Assessment, Mark, Framework, Standard, Criterion, Document, Chunk, EvidenceLink, Verdict, Review, SelfStudy, Survey, Response, Kpi, Audit, Finding, Action, Risk, Job, LlmUsage, AuditLog, Subscription
- Uploaded files stay on the VM disk, outside the web root

## 2.8 Security
Only 80 and 443 open; SSH through IAP only; database never public; secrets in a root-owned .env (mode 600); no service-account keys; only Caddy publishes ports.

Outbound traffic (phase 10):
- The worker calls Vertex AI.
- The API sends SMTP on port 587, and HTTPS on port 443 to identity providers for single sign-on (AUTH-3).
- The HTTPS calls go only to each university's configured issuer and the endpoint hosts frozen when it was saved. Addresses are checked after resolution: no private, loopback, link-local, metadata, CGNAT or reserved addresses, and no redirects. Each request has a 10-second and 1 MB limit.

Stored secrets:
- SSO client secrets and Super Admin authenticator keys are encrypted at rest (AES-256-GCM).
- The key, `SECRET_ENCRYPTION_KEY`, lives in the same root-owned .env and in the password manager, never in the database or backups.
- A restore needs the matching key (OPERATIONS.md).

## 2.9 Backups and operations
Nightly encrypted backup of database and files, kept 3 days. No disk snapshots. Weekly restore test, health probe every 5 minutes, uptime and resource alerts.

## 2.10 Growth
Other zircomium agents can share the VM, each with its own subdomain, containers and database. Move to 8 GB RAM before a second agent, or if memory is tight.
