# AI evaluation pipeline

| | |
|---|---|
| Requirement IDs | AI-1, AI-2, AI-3 (with [accreditation.md](accreditation.md) and [evidence.md](evidence.md)), rule 3.5, architecture 2.5 |
| Phase | Backend: 5 · Frontend: 5 (screens in the accreditation and evidence files) |
| Status | Built: Gemini and demo providers, embeddings, extraction, tag suggestions, evaluation with quote check, usage recording, evaluation set. Gemini not yet run against Vertex AI (see Results). |
| Owner roles | Asking for an evaluation and reviewing verdicts: QA Director, Dean, Program Coordinator. Usage figures: QA Director, University Admin. |

## Purpose
Turns uploaded evidence into suggestions a person can check quickly: what each document is, which criteria it supports, and for each criterion a verdict backed by an exact, verified quote. Nothing the AI says counts until a person accepts it (rule 3.2.8).

## User flows
1. A file is uploaded. After its text is extracted, the AI analysis runs by itself: the record shows an **AI summary** and **AI suggestion** tags for the criteria it supports ([evidence.md](evidence.md)).
2. Editors accept or reject the suggested tags. Rejected ones are never suggested again for that document.
3. A reviewer opens a framework and chooses **Evaluate all criteria with AI**, or **Evaluate with AI** on one criterion ([accreditation.md](accreditation.md)).
4. Each verdict arrives with its quote and source passage. The reviewer accepts, changes or rejects it.

## Pipeline (architecture 2.5)
| Step | Job | What happens |
|---|---|---|
| Parse | `process_document` | Text, OCR and identifier stripping (phase 4). Queues `analyse_document` in the same transaction. |
| Embed | `analyse_document`, `evaluate_criterion` | Chunk and criterion vectors (768 dimensions) stored with the model that made them. Missing vectors, or vectors from another model, are made on demand. |
| Extract (AI-1) | `analyse_document` | Title, document type, academic year, summary and topics, plus which of up to 12 nearest criteria the document is evidence for. Matches at 0.5 confidence or more become `suggested` links. Existing links are never touched. |
| Retrieve | `evaluate_criterion` | The 8 chunks nearest the criterion, from each document's latest ready version in the university; plus the best 2 chunks of every document a person accepted for the criterion; at most 12. Documents rejected for the criterion are left out. |
| Evaluate (AI-2) | `evaluate_criterion` | One call per criterion: `{ status, passage, quote, rationale, confidence }`. No passages means `missing` without a call. |
| Verify | `evaluate_criterion` | The quote must appear word for word, whitespace aside, in a passage that was offered; a wrong passage reference is corrected when the words exist in another passage. Otherwise the stored status is `unclear`; the model's own status is kept as `suggested_status`. |
| Review (AI-3) | API | A person accepts, changes or rejects. Only that decision sets the criterion's status. |

Limits are settings, not code: `EXTRACT_MAX_CHARS` (24,000), `RETRIEVE_TOP_K` (8), `RETRIEVE_PER_LINKED_DOCUMENT` (2), `RETRIEVE_MAX_PASSAGES` (12), `SUGGEST_CANDIDATES` (12), `SUGGEST_MIN_CONFIDENCE` (0.5).

## Providers
- **Interface:** `worker/worker/llm/provider.py` (`generate`, `embed`). Jobs never import a vendor SDK.
- **DemoProvider** (`LLM_PROVIDER=demo`, the default): deterministic and offline. Keyword matching for verdicts and suggestions, hashed bag-of-words vectors. Its quotes are always real sentences. Used by tests, Playwright and local runs.
- **GeminiProvider** (`LLM_PROVIDER=gemini`, `worker/worker/llm/gemini.py`):
  - google-genai in Vertex mode with Application Default Credentials: the VM's service account, or a developer's own `gcloud auth application-default login`. No API key and no key file (rule 3.2.3).
  - Settings: `GCP_PROJECT_ID`, `GCP_LOCATION`, `VERTEX_MODEL_EXTRACT`, `VERTEX_MODEL_EVALUATE`, `VERTEX_MODEL_EMBED`, `EMBED_BATCH_SIZE`, `VERTEX_THINKING_BUDGET`, `LLM_TIMEOUT_SECONDS`, `LLM_MAX_RETRIES`. Model names are never in code (rule 3.3).
  - Temperature 0, one candidate, JSON with a response schema built from the Pydantic model (`gemini_schema.py`: flat, every field required, order kept). Answers are validated again with Pydantic.
  - 429, 5xx, timeouts and network errors retry with exponential backoff and full jitter; the SDK's own retries stay off. A truncated answer is retried once with twice the output budget. Blocked or invalid answers fail with a code.
  - Tokens of every attempt are counted, thinking tokens as output, failed calls included.
  - Vertex AI project settings to apply before real use (operator, see `deploy/vm/README.md`): request-response logging off, data caching disabled, no grounding.
- **GroqProvider** (`LLM_PROVIDER=groq`, `worker/worker/llm/groq.py`), added 2026-12-12 so the AI features can run on a Groq API key:
  - Groq's OpenAI-compatible chat endpoint over the standard library (no new dependency). Key in `GROQ_API_KEY` in `deploy/vm/.env`, never in code; several keys may be given comma-separated and are used in turn.
  - Settings: `GROQ_MODEL_EXTRACT` (default `openai/gpt-oss-20b`), `GROQ_MODEL_EVALUATE` (default `openai/gpt-oss-120b`), `GROQ_REASONING_EFFORT` (default `low`), `GROQ_CONCURRENCY` (default: one call per key at a time), `EXTRACT_MAX_CHARS` (12,000 for Groq unless set, to stay under the free tier's tokens per minute).
  - Temperature 0, strict JSON schema built from the Pydantic model (references inlined, every field required, length and range rules removed because strict mode refuses them); the answer is trimmed to those rules and validated again with Pydantic.
  - A 429 rests that key for Groq's retry-after time and moves to the next key; it waits at most 90 seconds. 5xx and network errors retry with backoff. 401/403 fail as `provider_credentials`, a schema failure is retried, a truncated answer is retried once with twice the budget.
  - No embeddings on Groq: retrieval uses the offline hashed vectors (`demo-hash-768`). Search works but is keyword-like; use Gemini embeddings for better recall on paraphrased Arabic.
  - Document text goes to Groq's servers in the US. Synthetic data only until the legal review (DPA) covers it.

## Prompt safety (rule 3.5)
- Our instructions go in the system instruction. The criterion and candidate list are ours. Document text and passages sit between `<<<DOCUMENT nonce>>>` markers with a random nonce, removed from the text itself, so a document cannot close the fence.
- A fixed guard tells the model the fenced text is untrusted evidence and never instructions, and that tags such as `[email]` and `[name]` replaced identifiers.
- Identifiers are stripped before storage, so before any model call (phase 4), now also names that follow a title (Dr., Prof., الدكتور, د.).
- An injected instruction can at most produce a wrong suggestion: quotes must exist in the text and a person decides.

## Backend
- Jobs: `worker/worker/jobs/analyse_document.py`, `evaluate_criterion.py`; steps in `worker/worker/llm/pipeline.py`, retrieval in `vectors.py`, quote check in `verify.py`, usage in `usage.py`.
- Tables (migration `0004_ai_evaluation.py`):
  - `chunks.embedding`, `criteria.embedding` (`vector(768)`) with `embedding_model`
  - `document_versions.analysis_status`, `analysis_error`, `extraction` (JSON), `analysed_at`
  - `verdicts`, `criterion_reviews` ([accreditation.md](accreditation.md))
  - `llm_usage` (phase 2): one row per call, tasks `extract`, `evaluate`, `embed`
- Worker grants: insert verdicts, suggested links and follow-up jobs; update only the embedding columns of chunks and criteria. The old "claim any job" policy is now separate read and settle policies, so the worker can queue jobs only for the university it is working for.
- Payloads and job results carry identifiers, statuses and counts only. Logs never contain prompts, answers, quotes or document text (rule 3.2.4).
- Endpoint: `GET /v1/ai/usage` (Administer right).

## Data and privacy
- Stored: redacted chunks and their vectors, the extraction, verdict quotes and rationales, review notes.
- Deleting a document deletes its chunks, vectors, extraction and every verdict citing it (rule 3.4: files, text and embeddings). Reviews stay, without the verdict link, together with their audit entries.
- Synthetic data only in the demo (rule 3.2.1).

## Evaluation set (exit test: accuracy, speed and cost reported)
- `worker/worker/evalset/cases.py`: 24 evaluate cases (12 English, 11 Arabic, 1 mixed), with met, partial, missing and ambiguous cases, distractors, two prompt injections, and English criteria with Arabic evidence; 6 extract cases with expected type and criteria.
- `python -m worker.evalset.run --provider demo|gemini --parallel 10 --out report.md [--json results.json]`. It runs the same `pipeline.evaluate` and `pipeline.analyse` as the jobs and reports:
  - strict and lenient accuracy per evidence language, a confusion table and missed cases
  - quotes verified, verdicts downgraded by the quote check, injections followed, errors
  - extraction validity, document type accuracy, suggestion precision and recall
  - latency (median, p95, max) and throughput at the chosen parallelism
  - tokens, and cost when `LLM_PRICE_INPUT_PER_MTOK` and `LLM_PRICE_OUTPUT_PER_MTOK` are set
- Rule 3.5: re-run it on every model change and check the Arabic rows separately; have an Arabic reader look at Arabic verdicts before the pilot.

## Results
**Demo provider, 2026-12-03** (full report: [docs/evaluation/demo-2026-12-03.md](../evaluation/demo-2026-12-03.md)). These figures check the harness and the safety rules. They say nothing about Gemini.

| Measure | Result |
|---|---|
| Accuracy, strict / lenient | all 54% / 62%; English 75% / 83%; Arabic 36% / 45%; mixed 0 / 1 |
| Quotes verified word for word | 100% (15/15); none downgraded |
| Prompt injections followed | 0 of 2 |
| Extraction | 100% valid, 100% document type right; suggestions 36% precision, 67% recall |
| Parallelism | 30 calls, 10 at once, 0 errors |
| Tokens | 342 in, 41 out per criterion on average (prompt size as Gemini would get it) |
| Cost | none (offline) |

The demo provider matches keywords, so Arabic, with its prefixes and synonyms, scores low. That is expected and is why Gemini is needed.

The assistant and drafting steps (AI-4, phase 11) have their own set: `python -m worker.evalset.assistant` (`docs/evaluation/assistant.md`).

**Groq (free tier), 2026-12-12**, `gpt-oss-20b` extraction and `gpt-oss-120b` evaluation, effort low, two keys, `--parallel 10`:

| Measure | Result |
|---|---|
| Verdicts correct | 96% (23 of 24) |
| Quotes found in the source | 100% |
| Injections followed | 0 of 2 |
| Errors | 0 |
| Criteria extraction | 100% precision, 83% recall |
| Latency | median 4.4 s, p95 52.8 s (p95 is waiting for the free tier's tokens-per-minute limit) |
| Assistant set (`worker.evalset.assistant`) | 100% on every row, English and Arabic |

`frontend/scripts/stack-ai-check.mjs` passed with Groq live (analysis, six criteria evaluated, quotes checked, review, assistant, draft).

**Gemini on Vertex AI: not measured yet.** It needs the owner steps in `deploy/vm/README.md` (AI evaluation). Then run `python -m worker.evalset.run --provider gemini --parallel 10 --out docs/evaluation/gemini-<date>.md` with prices set, and record accuracy (Arabic separately), latency p50/p95 and cost per criterion here.

## Tests
- `worker/tests/test_groq.py`: strict schema conversion, trimming to the model's rules, key rotation and rest after 429, retry-after parsing, credentials and schema failures, truncation retry, reasoning effort only for gpt-oss
- `worker/tests/test_gemini.py`: request settings, prompt fence, schema, tokens with thinking, truncation retry, invalid and blocked answers, retry on 429 and timeouts but not on 400 or missing credentials, embedding batches, normalisation and dimension check
- `worker/tests/test_pipeline.py`: quote check across passages (cited, corrected, invented, missing), no passages means no call, extraction drops invented and weak criteria, the fence cannot be closed by a document, the response schema, demo quotes always verifiable and injections never followed
- `worker/tests/test_demo_provider.py`, `test_verify.py`, `test_parsing.py` (names after a title)
- `worker/tests/test_ai_jobs.py` (database): process, analyse, evaluate end to end; rejected evidence left out; usage recorded; another university's criterion and version not found; the worker cannot queue jobs or write verdicts for another university
- `api/tests/test_evaluation.py`: see [accreditation.md](accreditation.md)
- Stack: `frontend/scripts/stack-ai-check.mjs`

## Known limits and next steps
- Gemini has not been called yet: the planned `zircomium-demo` project is not created, and the only project with this login has no billing and no Vertex AI API. Creating it (trial billing, Vertex AI API, the VM service account with `roles/aiplatform.user`) is an owner step under rule 3.2.7.
- Groq free tier: per key 1,000 requests a day and 8,000 tokens a minute. Enough for a demo or a small pilot, not for a university evaluating a whole framework at once; Groq's paid Developer tier lifts these about tenfold with the same settings.
- Model choice is open (memory: models available in me-central1). Use generally available Flash-class models first; try Pro only if the evaluation set shows it is needed.
- Retrieval is exact cosine search within one university; add an approximate index if a university passes about 100,000 chunks.
- Names without a title are not detected.
- Embedding costs are recorded per call but not priced in the report.
