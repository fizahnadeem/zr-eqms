# EQMS API Contract

This document lists the HTTP endpoints that exist today and the server-side data functions the pages call. It separates implemented behaviour from planned endpoints.

## API service (FastAPI, private)

Built in phase 2 (`api/`). The API is never public: Caddy routes to web, and web calls the API from the server side through `frontend/lib/api/server-client.ts`. Every request needs the `x-proxy-secret` header. Only `GET /health` is exempt. A request without the secret gets `401 {"error":"proxy_secret_invalid"}` before routing, so unknown paths cannot be discovered. Errors use the same `{ "error": "<code>", "fields"?: [...] }` shape as the web routes. Details of the platform are in `docs/features/platform.md`.

| Method | Path | Response | Notes |
| --- | --- | --- | --- |
| `GET` | `/health` | `200 {"status":"ok"}` | Docker liveness. No secret needed and no database call. |
| `GET` | `/v1/status` | `200 {"status":"ok"\|"unavailable","database":"ok"\|"unavailable","migration":"0015"\|null}` | Readiness. |

Every `429 rate_limited` answer carries `Retry-After` in seconds: the limit's window (15 minutes for sign-in, SSO discovery, public surveys and the public transparency page; an hour for the assistant and the digest).

### Sign-in (`/v1/auth`, phase 3)

JSON bodies use camelCase. The session is an HttpOnly cookie (`__Host-eqms_session` in production). Every state-changing request after sign-in must send `X-CSRF-Token`. A missing or stale token gets `403 {"error":"csrf_invalid"}`. Details: `docs/features/auth-and-roles.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/auth/link` | `{"email"}` | `202 {"linkMinutes":15}`, always, whether or not the address is invited. An invited, eligible user receives an email with `${PUBLIC_URL}/sign-in/verify#token=…`. Under active Required single sign-on, only External Reviewers, University Admins and QA Directors receive it; the answer is the same (phase 10). | `429 rate_limited` (20 per IP, 5 per address, per 15 minutes) |
| `POST` | `/v1/auth/verify` | `{"token"}` | `200 Me` plus `csrfToken`, and `Set-Cookie`. The link is used up. | `400 link_invalid` (unknown, expired, used, or the user is not eligible) |
| `GET` | `/v1/auth/me` | none | `200 Me` | `401 unauthenticated` |
| `POST` | `/v1/auth/csrf` | none | `200 Me` with a new `csrfToken`. The old token stops working. | `401 unauthenticated` |
| `POST` | `/v1/auth/logout` | none (CSRF header) | `204`. The session ends and the cookie is deleted. | `401`, `403 csrf_invalid` |

`Me` is `{"userId","email","name","role","universityId","universityName","accessExpiresAt","dataMode","plan","features"}`. `accessExpiresAt` is the earlier of the user's and the university's end (phase 9). `dataMode` is `"synthetic"` unless the installation allows real data and the university has a written approval in force (phase 9). `plan` is `basic`, `pro` or `enterprise` and `features` lists what it includes (`ai`, `outcomes`, `quality`, `extraRegulators`, `sso`; phase 10, `docs/features/plans.md`). It matches `frontend/features/auth/types.ts` `SessionUser`.

### Single sign-on (`/v1/auth/sso`, `/v1/sso`, phase 10)

OpenID Connect sign-in for universities on Enterprise (AUTH-3, `docs/features/sso.md`). `discover`, `start` and
`callback` are public. `callback` opens the same session as `verify`, with `method: "sso"` and an absolute limit of
`SSO_SESSION_MAX_HOURS` (8).

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/auth/sso/discover` | `{"email"}` | `200 {"sso": null \| {"mode":"optional"\|"required","startUrl":"/api/v1/auth/sso/start?domain=…"}}`, by the email's domain only. `null` for an unknown domain, a malformed address, mode Off or a plan without `sso`. | `422` (over 320 characters), `429 rate_limited` (60 per IP per 15 minutes) |
| `GET` | `/v1/auth/sso/start?domain=` | none | `302` to the provider's authorization endpoint (state, nonce, PKCE S256), with the 10-minute `__Host-eqms_sso` cookie | refusals are `303` to `/sign-in/sso-refused?reason=unavailable` or `busy` (20 per IP per 15 minutes) |
| `GET` | `/v1/auth/sso/callback?code=&state=` | the provider's redirect | `303` to `/dashboard` with `Set-Cookie` (session); the `eqms_sso` cookie is deleted | every refusal is audited (`ssoSignInRefused`) and answers `303` to `/sign-in/sso-refused?reason=` `unverified`, `expired`, `busy`, `unavailable` or `generic` (40 per IP per 15 minutes) |
| `GET` | `/v1/sso` | none | `200 {"configured","provider","mode","domains","lastSuccessAt","supportEmail"}`, read-only, no client ID or secret | `401`, `403 forbidden` (needs Administer) |
| `DELETE` | `/v1/users/{id}/sso-link` | none (CSRF) | `200 UserOut` with `ssoLinked: false`. Audits `ssoLinkCleared` and emails the person. Mode, role and sessions are unchanged. | `401`, `403`, `404 not_found`, `409 sso_not_linked` |

### Users and audit log (`/v1`, phase 3)

All of these need a session with the Administer right (`qaDirector` or `universityAdmin`) and the CSRF header. Otherwise they return `401 unauthenticated`, `403 forbidden` or `403 csrf_invalid`. Everything is limited to the caller's university by row-level security. Another university's user is `404 not_found`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/users` | none | `200 UserOut[]`, sorted by name | |
| `POST` | `/v1/users` | `{"email","name","role","program"?,"accessExpiresOn"?}` | `201 UserOut` (`status: "invited"`). An invitation email is sent and `userInvited` is audited. An External Reviewer without `accessExpiresOn` gets 30 days. | `409 email_unavailable` (any university), `422 invalid_request`, `422 access_end_invalid` (past, or more than 90 days ahead for a reviewer) |
| `PATCH` | `/v1/users/{id}` | `{"role"?, "status"?: "active"\|"suspended", "accessExpiresOn"?: "YYYY-MM-DD"\|null}` | `200 UserOut`. Audited as `roleChanged`, `accountSuspended`, `accountReactivated` or `accessChanged` (`from`, `to`). Suspension ends open sessions. `null` removes the end date; omitted keeps it. Becoming an External Reviewer without an end applies 30 days. | `404 not_found`, `409 cannot_change_self`, `422 invalid_request`, `422 access_end_required` (reviewer without an end), `422 access_end_invalid` |
| `GET` | `/v1/audit-log` | query: `action`, `actor` (part of the name, any case; `%` and `_` are literal), `targetType`, `from`, `to` (UTC days, inclusive), `before` (id of the previous page's last entry), `limit` (1-200, default 200) | `200 AuditEntryOut[]` (`{"id","at","actor","action","target","targetType"}`), newest first. A page shorter than `limit` is the last. | `422`, `403` |
| `POST` | `/v1/exports/{dataset}` | `dataset`: `users` or `audit-log`; for `audit-log` the same query filters as above (CSRF) | `200 text/csv` attachment, UTF-8 with BOM, formula-like cells prefixed with `'`. Users: `name,email,role,status,last_active,access_expires_on,sso_linked`. Audit log: `at,actor,action,target_type,target`, up to 50,000 rows. Audits `dataExported` (`dataset`, `rows`). Administer right. | `422`, `403` |

`UserOut` is `{"id","name","email","role","program","status","lastActive","accessExpiresOn","accessExpired","ssoLinked","collegeId","programIds"}`. `accessExpiresOn` is the last day of access, inclusive (UTC), or null. Access errors carry `"fields":["accessExpiresOn"]`. `AuditEntryOut` is `{"id","at","actor","action","target"}`. Both match `frontend/features/admin/types.ts`.

### Role scoping (`/v1`, phase 11)

**The scope rule, for every route below and in Outcomes, Course files, Academics, Evidence and Audits.** A Dean works within their college's programmes, a Programme Coordinator within their programmes, Faculty within the courses they teach. QA Directors, University Admins and External Reviewers keep the whole university (External Reviewers stay read-only). A same-university person outside the scope gets `404 not_found`, as if the record did not exist; a missing right stays `403 forbidden`; lists leave out what is out of scope. Records with no programme (a university-wide evidence record, an audit without a programme, a KPI or survey finding) stay open to everyone with the right. The table of who sees what is in `docs/features/auth-and-roles.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/me/scope` | none | `200 {"whole","programIds","courseIds","seenProgramIds"}`. `whole` is true for whole-university roles; `seenProgramIds` adds, for Faculty, the programmes of the courses they teach. | |
| `GET` | `/v1/colleges` | none | `200 [{"id","code","name","programIds"}]`, by name | |
| `POST` | `/v1/colleges` | `{"code","name"}` | `201` the college list. Administer right. Audits `collegeCreated`. | `409 college_code_exists` (`fields: ["code"]`, case ignored), `422`, `403` |
| `PUT` | `/v1/colleges/{id}` | `{"code","name"}` | `200` the college list. Audits `collegeUpdated`. | `404 college_not_found`, `409 college_code_exists`, `403` |
| `DELETE` | `/v1/colleges/{id}` | none | `204`. Its programmes and Deans keep no college. Audits `collegeDeleted`. | `404 college_not_found`, `403` |
| `PUT` | `/v1/programs/{id}/college` | `{"collegeId": id \| null}` | `204`. Administer right. Audits `programCollegeChanged`. | `404 program_not_found`, `404 college_not_found`, `403` |
| `PUT` | `/v1/users/{id}/scope` | Dean: `{"collegeId": id \| null}`; Programme Coordinator: `{"programIds": [id, …]}` (100 at most, replaces the list) | `200 UserOut`. Administer right. Audits `scopeChanged`. | `404 not_found`, `404 college_not_found`, `404 program_not_found`, `422 scope_not_applicable` (any other role), `403` |
| `GET` | `/v1/instructors` | none | `200 [{"id","name"}]`: active or invited accounts with a teaching role (Faculty, Programme Coordinator, Dean, QA Director), by name. Id and name only. Review right. | `403` |
| `PUT` | `/v1/courses/{id}/instructor` | `{"userId": id \| null}` | `204`. Review right, and the course in scope. Sets `instructorId` and the course's instructor name. Audits `instructorAssigned`. | `404 course_not_found`, `404 user_not_found`, `422 instructor_role`, `404 not_found` (out of scope), `403` |

`UserOut` gains `collegeId` and `programIds`. `CourseOut` (Outcomes) gains `instructorId`. `EvidenceOut` gains `programId` and `canChange`; `POST /v1/evidence` takes an optional form field `programId` (a programme the caller sees, else `404 not_found`; unknown: `404 program_not_found`). Audits take an optional `programId` and return it.

### Evidence (`/v1/evidence`, phase 4)

Any signed-in user reads their own university's evidence. Changes need the Edit right (QA Director, Dean, Program Coordinator, Faculty) and the CSRF header. `{code}` is the document code (`EV-001`), unique per university and never given twice: a deleted record's code is not reused, so a citation of it keeps showing as missing (migration 0024). Another university's document returns `404 evidence_not_found`. Details: `docs/features/evidence.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/evidence` | none | `200 EvidenceOut[]`, sorted by code | |
| `GET` | `/v1/evidence/{code}` | none | `200 EvidenceOut` | `404 evidence_not_found` |
| `GET` | `/v1/evidence/{code}/text` | none | `200 {"version","processing","pages":[{"page","text"}]}`: the latest version's extracted text, identifiers already removed | `404` |
| `POST` | `/v1/evidence` | multipart: `file`, `title`, `type`, `program`, `owner`, `expiresOn`?, `note`? | `201 EvidenceOut` (`processing: "queued"`). Queues `process_document` and audits `evidenceUploaded`. | `413 file_too_large`; `422 file_type_not_allowed`, `file_content_mismatch`, `file_empty` or `invalid_request` (with `fields`) |
| `POST` | `/v1/evidence/{code}/versions` | multipart: `file`, `owner`, `expiresOn`?, `note`? | `201 EvidenceOut` with the new version queued. Audits `evidenceVersioned`. | as above, plus `404` |
| `DELETE` | `/v1/evidence/{code}` | none | `204`. The file, versions, text, vectors, AI summary, links and the verdicts quoting it are deleted. Audits `evidenceDeleted`. | `404` |
| `POST` | `/v1/evidence/{code}/tags` | `{"criterionId"}` (criterion uuid from `/v1/frameworks`) | `201 EvidenceOut` with an accepted manual link. Audits `evidenceLinked`. | `404 evidence_not_found` or `criterion_not_found` (also for another university's criterion) |
| `PATCH` | `/v1/evidence/{code}/tags/{tagId}` | `{"status":"accepted"\|"rejected"}` | `200 EvidenceOut`. Audits `tagAccepted` or `tagRejected`. | `404 tag_not_found` |

`EvidenceOut` matches `frontend/features/evidence/types.ts` `EvidenceItem`:
- `id`, `title`, `type`, `program`, `fileName`, `sizeKb`, `owner`, `expiresOn`, `uploadedAt`
- `processing` (`queued`, `processing`, `ready`, `failed`)
- `processingError`: a code such as `file_unreadable`, `too_many_pages` or `no_text_found`
- `language`: `en`, `ar`, `mixed` or null
- `scanned`, `pageCount`
- `analysis` (phase 5): null before text extraction, then `{"status":"queued"|"running"|"done"|"failed","errorCode","title","documentType","academicYear","summary","topics"}`
- `tags`: `[{"id","criterionId","criterionTitle","framework","status","confidence","source"}]`
- `versions`: `[{"version","uploadedAt","uploadedBy","note","fileName"}]`

Allowed files are PDF, DOCX, XLSX, JPG/JPEG, PNG and TIF/TIFF, up to `MAX_UPLOAD_MB` (20). The kind is read from the bytes and must match the extension.

### Frameworks (`/v1/frameworks`, phases 4, 5 and 10)

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/frameworks` | none | `200 FrameworkOut[]`: `{"id","code","name","body","version","importedOn","criteriaCount","criteria":[CriterionOut]}` | |
| `GET` | `/v1/frameworks/{id}` | none | `200 FrameworkOut` | `404 framework_not_found` |
| `GET` | `/v1/frameworks/{id}/mock-review` | none | `200 MockReviewOut` (phase 11, ACC-4): `{"frameworkId","criteria","major","minor","observation","ready","findings":[{"criterionId","code","standard","title","severity","questions":[{"rule","severity","codes"}]}]}`. Rule codes: `notMet`, `partlyMet`, `undecided`, `noEvidence`, `expiredEvidence` (`codes` names the records), `noNarrative`, `narrativeDraft`, `narrativeUncited`, `verdictWaiting`, `newEvidence`. Findings are criteria with at least one question, most serious first; counts are criteria by their most serious question; `ready` means no major. Computed per request, nothing stored, not audited. Any signed-in user. | `404 framework_not_found` |
| `POST` | `/v1/frameworks/{id}/evaluate` | none | `202 {"queued","alreadyRunning"}`: one `evaluate_criterion` job per criterion not already queued or running. Audits `evaluationRequested`. Needs the Review right. | `404`, `403 forbidden` |

`CriterionOut`: `{"id","code","standard","title","weight","status","evidenceIds","awaitingReview","evaluating","newEvidence"}`. `newEvidence` (phase 11) is true when the criterion has an AI verdict and, since the latest one, an evidence link was accepted or a linked document's new version finished processing; it never starts an evaluation. `status` is the final status of the latest human review, `unclear` until there is one. `evidenceIds` are the codes of accepted evidence links. `awaitingReview` is true when an AI verdict is newer than the latest review.

The import format is described in `docs/features/accreditation.md`.

### Criteria and AI verdicts (`/v1/criteria`, phase 5)

Any signed-in user reads; evaluations and reviews need the Review right (QA Director, Dean, Program Coordinator) and the CSRF header. Another university's criterion returns `404 criterion_not_found`. Details: `docs/features/accreditation.md`, `docs/features/ai-evaluation.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/criteria/{id}` | none | `200 {"criterion":CriterionOut,"framework":{"id","name","body","version"},"verdict":VerdictOut\|null,"reviews":[ReviewOut],"evaluation":{"status":"idle"\|"queued"\|"running"\|"failed","errorCode"}}` | `404` |
| `POST` | `/v1/criteria/{id}/evaluate` | none | `202 {"queued","alreadyRunning"}`. Audits `evaluationRequested`. | `404`, `403` |
| `POST` | `/v1/criteria/{id}/reviews` | `{"decision":"accepted"\|"changed"\|"rejected","finalStatus"?,"note","verdictId"?}` | `201` with the criterion detail. Accepted takes the verdict's status, changed takes `finalStatus`, rejected keeps the current status. Audits `verdictReviewed`. | `422 invalid_request` (note missing for change or reject; no `finalStatus` for change), `409 no_verdict`, `409 verdict_outdated`, `404`, `403` |

- `VerdictOut`: `{"id","status","suggestedStatus","verified","quote","rationale","confidence","evidenceId","evidenceTitle","page","sourceText","passages","provider","model","createdAt"}`. `status` is after the quote check; `suggestedStatus` is what the model said. `sourceText` is the stored chunk the quote was checked against.
- `ReviewOut`: `{"id","decision","finalStatus","aiStatus","note","reviewer","reviewerRole","verdictId","at"}`, newest first.

### Dashboard (`/v1/dashboard`, phase 11)

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/dashboard` | none | `200 {"readiness":[{"frameworkId","name","version","score","met","total","awaitingReview","standards":[{"standard","score","met","total"}]}],"trend":[{"term","attainment","programs"}],"target","programs":[{"programId","code","name","attainment"\|null,"plosAttained","plos"}],"deadlines":[{"date","kind":"audit"\|"visit"\|"action"\|"expiry"\|"survey","title","href"}]}`. Anyone signed in. Readiness weights met 1, partly met 0.5. Trend and programmes need the `outcomes` feature and follow the caller's scope; audits, actions and surveys in deadlines need `quality`. Deadlines: the next 90 days, 12 at most. | `401` |
| `GET` | `/v1/dashboard/insights` | none | `200 {"insights":[{"kind","severity":"high"\|"medium"\|"low","count","codes":[up to 5],"href"}]}`. Anyone signed in. Kinds: `overdueActions`, `highRisks`, `evidenceExpired`, `evidenceExpiring`, `criteriaMissing`, `criteriaAwaitingReview`, `plosBelowTarget`, `kpisOffTarget`, `policiesOverdue`, `visitSoon` (count = days). Most urgent first; follows plan and scope. | `401` |
| `POST` | `/v1/dashboard/insights/digest` | `{"locale":"en"\|"ar"}` | `200 {"status":"drafted"\|"rejected","text","model","insights":[...],"suggestion":true}`. Feature `ai`, Edit right (like the assistant: it spends model tokens), CSRF. An AI suggestion written only from the signals; withheld (`rejected`, empty text) if it uses a number that is not one of the signals' counts (numbers inside the signal labels do not count; Eastern Arabic digits are compared as 0-9) or a record code not listed. Never stored. Shares the assistant's rate limit. | `402`, `403`, `409 no_insights`, `422 request_too_large`, `429`, `502`, `504` |

### AI usage (`/v1/ai`, phase 5)

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/ai/usage` | none | `200 {"since","rows":[{"task","provider","model","calls","failures","inputTokens","outputTokens","averageLatencyMs"}]}` for the last 30 days. Needs the Administer right. | `403` |

### AI assistant and drafting (`/v1/assistant`, phase 11)

Plan feature `ai`; CSRF on both; 30 calls per person per hour. Nothing is stored: the request travels to the worker over Postgres NOTIFY and the answer comes back the same way (`docs/features/assistant.md`). Token counts go to `llm_usage` (tasks `assist`, `draft`).

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/assistant/ask` | `{"question" (3-1000),"locale":"en"\|"ar"}` | `200 AssistantReply`. Anyone signed in; only university-wide evidence and evidence of programmes in the caller's scope is searched. | `402 plan_required`, `422`, `422 request_too_large` (fields `text`: over 4,000 characters, or a request over the 8,000-byte NOTIFY limit), `429 rate_limited`, `502 assistant_failed` (also when the database cannot pass the request on), `504 assistant_timeout` |
| `POST` | `/v1/assistant/draft` | `{"kind":"selfStudy","criterionId","locale"}` or `{"kind":"courseReport","courseId","locale"}` | `200 AssistantReply`, never saved. Edit right. The course must be in scope; the course report also needs the `outcomes` feature. | `402`, `403`, `404 not_found`, `409 no_marks`, `422`, `422 request_too_large`, `429`, `502`, `504` |

- `AssistantReply`: `{"status":"answered"|"drafted"|"no_evidence"|"unsupported"|"rejected","text","sources":[{"code","label","quote"}],"dropped","model","suggestion":true}`. `unsupported`: no citation matched a document word for word, so `text` is empty. `rejected`: a narrative used a number not in the figures, so `text` is empty. `dropped`: citations or codes removed by the check.

### Delete my data (`/v1/me`, phase 6)

Any signed-in user, for themselves only (EVD-3). See `docs/features/settings.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/me/deletion` | none (CSRF header) | `200 {"requestedAt","completedAt","backupsClearBy","documentsDeleted","filesDeleted"}`. Carried out at once: the documents the caller created (with versions, text, vectors, links and verdicts) and their files are deleted, their name is replaced by "Deleted user" in the audit log, reviews and version uploader, and the account and its sessions are deleted. The session cookie is cleared, a confirmation email is sent, and `deletionRequested` is audited with counts only. `backupsClearBy` is the time plus `BACKUP_RETENTION_DAYS` (3). | `409 last_administrator` (the only active QA Director or University Admin), `403 csrf_invalid`, `401` |

Since phase 11 (same router, CSRF on writes):

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/me/export` | none (CSRF header: the export writes an audit entry) | `200 {"exportedAt","university","profile":{"name","email","role","status","program","createdAt","lastLoginAt","accessExpiresAt","notificationPrefs"},"documents":[{"code","title","type","program","createdAt","versions"}],"reviews":[{"criterion","decision","finalStatus","aiStatus","note","createdAt"}],"auditEntries":[{"at","action","targetType","targetId"}],"notes":[…]}`. The caller's own data only; no files, no extracted text, no audit details. Audits `personalDataExported` with counts. | `403 csrf_invalid`, `401` |
| `GET` | `/v1/me/notification-preferences` | none | `200 {"evidenceExpiry","auditDue","earlyWarnings","weeklyDigest"}` (booleans; defaults on, except `earlyWarnings`) | `401` |
| `PUT` | `/v1/me/notification-preferences` | the same four booleans | `200` the saved choices. Audits `notificationPreferencesChanged` with the changed keys, only when something changed. | `422`, `403 csrf_invalid` |

### Notifications (`/v1/notifications`, phase 10)

The top bar's bell, for the signed-in person. Computed on request, stored nowhere. See `docs/features/app-shell.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/notifications` | none | `200 [{"id","kind","code","title","date","count","target"}]`. `kind`: `evidenceExpiring` and `evidenceExpired` (within 30 days, everyone), `tagsPending` (a count, the Edit right), `actionOverdue` (corrective actions not done and past due, plans with quality operations; `target` is the finding id). At most 20 of each kind. `id` is stable until what it is about changes. | `401` |

### Outcomes (`/v1`, phase 7)

Everyone in the university can read these, within their scope (phase 11, see Role scoping). Mapping and marks need the Edit right and the course in scope. Importing a programme needs the Administer right. Attainment figures are exact fractions rounded half up to one decimal; `null` means no marks yet. Method and import formats: `docs/features/outcomes.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/programs` | none | `200 [{"id","code","name","courseCount"}]` | |
| `GET` | `/v1/programs/{id}` | none | `200 ProgramDetail`: `{"id","code","name","passThreshold","peos":[{"id","code","statement"}],"plos":[PloOut],"courses":[CourseOut],"trend":[{"term","startsOn","attainment","plos"}]}`. `PloOut` is `{"id","code","statement","bloom","target","peos","attainment","attained"}`. `CourseOut` is `{"id","code","title","term","instructor","clos":[CloOut],"ploAttainment","lastImport","marksRows","students"}`. `CloOut` is `{"id","code","statement","target","contributions","students","attainment","attained"}`. | `404 program_not_found` |
| `POST` | `/v1/programs` | the programme import JSON (`docs/features/outcomes.md`) | `201 ProgramDetail`. Creates a course file for each course. Audits `programImported`. | `409 program_exists`, `422 invalid_request`, `403` |
| `PUT` | `/v1/clos/{cloId}/plos/{ploId}` | `{"level":0..3}` (0 removes the link) | `204`. Audits `mappingChanged` with `from` and `to`. | `404 outcome_not_found` (also for a PLO of another programme), `409 course_file_locked` (the course's file is approved: reopen it first; QA review), `403` |
| `PATCH` | `/v1/peos/{id}` | `{"statement"}` (phase 11) | `200 ProgramDetail`. Edit right and the programme in scope. Audits `outcomeEdited` with the changed fields. | `404 outcome_not_found`, `422`, `403` |
| `PATCH` | `/v1/plos/{id}` | `{"statement"?,"target"?: 1..100}` (phase 11) | `200 ProgramDetail`. Edit right and the programme in scope. Audits `outcomeEdited`; a target change records `from` and `to`. Codes, Bloom levels and mappings are not changed here. | `404 outcome_not_found`, `422`, `403` |
| `PATCH` | `/v1/clos/{id}` | `{"statement"?,"target"?: 1..100}` (phase 11) | `200 ProgramDetail`. Edit right and the course in scope. Audits `outcomeEdited`. | `409 course_file_locked` (the course file is approved: reopen it first), `404`, `422`, `403` |
| `GET` | `/v1/terms` | none | `200 [{"name","startsOn","endsOn","courses"}]` (phase 11): terms named by courses the caller sees, plus dated terms with no course yet; ordered by start date, undated last. Trends order terms by these dates. | |
| `PUT` | `/v1/terms/{name}` | `{"startsOn","endsOn"?}` | `200` the term list. Administer right. Audits `termSaved`. | `422 invalid_request` (`endsOn` not after `startsOn`, or a name over 40 characters), `403` |
| `DELETE` | `/v1/terms/{name}` | none | `200` the term list. Removes the dates only. Administer right. Audits `termDeleted`. | `404 term_not_found`, `403` |
| `POST` | `/v1/courses/{id}/marks` | `{"csv"}` (2 MB at most) | `201 {"rows","students","course":CourseOut}`. Replaces the course's marks in one transaction. Audits `marksImported` with counts. | `422 invalid_marks` with `fields: ["row:<line>:<reason>"]`, `422 no_rows`, `422 too_many_rows`, `404 course_not_found`, `409 course_file_locked`, `403` |

### Course files (`/v1/course-files`, phase 7)

`{id}` is the course offering's id. Details: `docs/features/course-files.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/course-files` | none | `200 [{"id","code","title","term","program","instructor","itemsDone","itemsTotal","requiredRemaining","reportStatus"}]` | |
| `GET` | `/v1/course-files/{id}` | none | `200` the summary plus `{"items":[{"key","required","done","doneBy","doneAt","evidenceCode"}],"outcomes":CourseOut,"narrative","sources","approvedBy","approvedAt","reopenedBy","reopenedAt","reopenNote"}` | `404 course_file_not_found` |
| `PATCH` | `/v1/course-files/{id}/items/{key}` | `{"done"?,"evidenceCode"?}`. `evidenceCode` (phase 11) is `EV-` and 3 to 6 digits, or `""` to remove the link. | `204`. Audits `courseFileUpdated` with the item and, when changed, the evidence code. Needs Edit. | `404 checklist_item_not_found`, `404 evidence_not_found`, `409 course_file_locked`, `422`, `403` |
| `POST` | `/v1/course-files/{id}/reopen` | `{"note"}` (3 to 1000 characters, phase 11) | `204`. Unlocks an approved file: the report goes back to `drafted` (or `empty`) and needs a new approval. The note is shown on the file. Audits `courseFileReopened` with the note's length only. Needs Approve and the course in scope. | `409 course_file_not_approved`, `422`, `403` |
| `PUT` | `/v1/course-files/{id}/report` | `{"narrative","sources"?}` | `204`. The status becomes `drafted`, or `empty` if the text is empty. Audits `courseReportSaved`. Needs Edit. | `409 course_file_locked`, `422`, `403` |
| `POST` | `/v1/course-files/{id}/report/draft` | `{"locale":"en"\|"ar"}` | `200 {"narrative","sources"}`: fixed sentences filled with the course's figures. No AI is used, and nothing is stored. Needs Edit. | `404`, `403` |
| `POST` | `/v1/course-files/{id}/report/approve` | none | `204`. Locks the checklist, the report and the course's marks. Audits `courseReportApproved`. Needs Approve. | `409 required_items_remaining`, `409 report_not_saved`, `409 course_file_locked`, `403` |

### Academics (`/v1`, phase 10)

ACD-1, `docs/features/academics.md`. Every route needs the `outcomes` plan feature (`402 plan_required` otherwise) and a session; writes need the CSRF header. Another university's records are `404`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/programs/{id}/curriculum` | none | `200 CurriculumOut[]`, latest date first | `404 program_not_found` |
| `POST` | `/v1/programs/{id}/curriculum` | `{"version","effectiveFrom","changes"?,"steps":[1-6 names]}` (Edit) | `201 CurriculumOut` (draft); audits `curriculumCreated` | `409 curriculum_version_exists`, `422` |
| `PUT`, `DELETE` | `/v1/curriculum/{id}` | `PUT`: as `POST` (Edit) | `200 CurriculumOut` / `204`; audits `curriculumUpdated` / `curriculumDeleted` | `409 curriculum_not_draft`, `404 curriculum_not_found` |
| `POST` | `/v1/curriculum/{id}/submit` | none (Edit) | `200 CurriculumOut`; audits `curriculumSubmitted` | `409 curriculum_not_draft` |
| `POST` | `/v1/curriculum/{id}/approve-step` | none (Approve) | `200 CurriculumOut`: the next step done; the last approves the version. Audits `curriculumStepApproved` (and `curriculumApproved`). Never by the version's author, and one person decides one step of a version (separation of duties). Curriculum changes hold the version's row, so two at once go one after the other. | `409 curriculum_not_submitted`, `409 own_curriculum`, `409 already_decided` |
| `POST` | `/v1/curriculum/{id}/return` | `{"note"}` (Approve) | `200 CurriculumOut` back in draft, steps cleared; audits `curriculumReturned` | `409 curriculum_not_submitted` |
| `GET` | `/v1/programs/{id}/questions` | none | `200 QuestionOut[]` | `403 forbidden` (External Reviewer) |
| `POST` | `/v1/courses/{id}/questions` | `{"cloId","text","bloom","marks"}` (Edit) | `201 QuestionOut` (draft); audits `questionAdded` | `404 clo_not_found` (not a CLO of the course), `422` |
| `PUT` | `/v1/questions/{id}` | as `POST` (author or Review right) | `200 QuestionOut`, back in draft; audits `questionUpdated` | `403`, `404 question_not_found` |
| `POST` | `/v1/questions/{id}/review` | none (Review right, not the author) | `200 QuestionOut` reviewed; audits `questionReviewed` | `409 own_question`, `409 question_not_draft` |
| `POST` | `/v1/questions/{id}/approve` | none (Approve) | `200 QuestionOut` approved; audits `questionApproved` | `409 question_not_reviewed` |
| `DELETE` | `/v1/questions/{id}` | none (author's draft, or Approve) | `204`; audits `questionDeleted` | `403` |
| `GET` | `/v1/programs/{id}/rubrics` | none | `200 RubricOut[]` | `404` |
| `POST`, `PUT`, `DELETE` | `/v1/courses/{id}/rubrics`, `/v1/rubrics/{id}` | `{"title","criteria":[{"name","weight","cloId"?,"description"?}]}` (1-12, weights add up to 100; Edit) | `201`/`200 RubricOut`, `204`; audits `rubricSaved` / `rubricDeleted` | `422 clo_not_in_course`, `422`, `404 rubric_not_found` |
| `GET` | `/v1/faculty` | none | `200 FacultyProfileOut[]`: filled-in profiles of accounts that are not suspended | |
| `GET`, `PUT` | `/v1/faculty/me` | `PUT`: `{"rank","qualification","specialisation","teachingHours"` (0-80, one decimal)`,"advisees","research":[{"title","year","kind"}]}` | `200 FacultyProfileOut` (`exists: false` before the first save); `PUT` audits `facultyProfileUpdated` | `403` (External Reviewer), `422` |
| `PUT` | `/v1/faculty/{userId}/workload-limit` | `{"workloadLimit"}` (1-80; Administer) | `200 FacultyProfileOut`; audits `workloadLimitChanged` | `404 profile_not_found` |
| `GET` | `/v1/programs/{id}/early-warnings` | none (Review right) | `200 {"programId","passThreshold","students","warnings":[EarlyWarningOut]}`, flagged students only; students are known from marks, attendance or Moodle activity (flags in the Moodle section) | `403`, `404` |
| `POST` | `/v1/programs/{id}/early-warnings/lookup` | `{"studentId"}` (Review right) | `200 EarlyWarningOut` (flags may be empty). The ID is hashed as at marks import and not stored or logged. | `404 student_not_found` |

`CurriculumOut` is `{"id","programId","version","effectiveFrom","changes","status","current","returnNote","createdBy","createdAt","submittedAt","approvedAt","steps":[{"name","done","doneBy","doneAt"}]}`. `QuestionOut` is `{"id","courseId","courseCode","cloId","cloCode","text","bloom","marks","status","authorId","author","reviewedBy","approvedBy","updatedAt"}`. `RubricOut` is `{"id","courseId","courseCode","title","criteria":[{"name","weight","cloId","cloCode","description"}],"updatedBy","updatedAt"}`. `FacultyProfileOut` is `{"userId","name","role","exists","rank","qualification","specialisation","teachingHours","workloadLimit","advisees","research","courses":[{"code","title","term","programCode"}],"updatedAt"}`. `EarlyWarningOut` is `{"code","flags":["failedCourse"|"missedAssessment"|"fallingMarks"],"level":"low"|"medium"|"high"|null,"courses":[{"code","term","average","failed","missing"}],"terms":[{"term","average"}]}`.

### Self-study (`/v1`, phase 8)

Everyone in the university can read these. Saving needs the Edit right and approving the Approve right. Details: `docs/features/accreditation.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/criteria/{id}/self-study` | none | `200 SectionOut`: `{"criterionId","content","citations","missingCitations","status":"empty"\|"draft"\|"approved","updatedBy","updatedAt","approvedBy","approvedAt"}`. `citations` are the `EV-` codes in the text, each once; `missingCitations` are those with no evidence record. | `404 criterion_not_found` |
| `PUT` | `/v1/criteria/{id}/self-study` | `{"content"}` (20,000 characters at most) | `200 SectionOut`. Unchanged text changes nothing. Changed text after approval returns the section to draft. Audits `sectionSaved` with counts. | `404`, `422`, `403` |
| `POST` | `/v1/criteria/{id}/self-study/approve` | none | `200 SectionOut`. Audits `sectionApproved`. | `409 section_empty`, `409 citation_missing` with `fields: ["citation:<code>"]`, `403` |
| `GET` | `/v1/frameworks/{id}/self-study` | none | `200 [{"criterionId","status","citations","updatedAt"}]` for saved sections | `404 framework_not_found` |

### Surveys (`/v1/surveys`, phase 8)

Everyone in the university can read these. Writes need the Edit right. Details: `docs/features/surveys.md`.

`SurveyIn` is `{"title":{"en","ar"?,"ur"?},"audience":"students"|"alumni"|"employers"|"faculty","closesOn"?,"questions":[{"id":"q1","type":"rating"|"single"|"text","prompt":{"en","ar"?,"ur"?},"options":[{"value","label":{"en","ar"?,"ur"?}}],"required"}]}`. There are 1 to 40 questions with unique ids. A single-choice question has 2 to 12 options with unique values; the other types have none.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/surveys` | none | `200 [SurveyOut]`, newest first. `SurveyOut` is `{"id","token","title","audience","status":"draft"\|"open"\|"closed","closesOn","questions","responses","createdAt"}`. | |
| `POST` | `/v1/surveys` | `SurveyIn` | `201 SurveyOut` (draft, with a new 24-character token). Audits `surveyCreated`. | `422`, `403` |
| `PUT` | `/v1/surveys/{id}` | `SurveyIn` | `200 SurveyOut`. Audits `surveyUpdated`. | `409 survey_not_draft`, `404 survey_not_found`, `422`, `403` |
| `POST` | `/v1/surveys/{id}/status` | `{"status"}` | `200 SurveyOut`. Allowed: draft → open, open → closed, closed → open. Audits `surveyUpdated` with `from` and `to`. | `409 invalid_transition`, `404`, `403` |
| `GET` | `/v1/surveys/{id}/results` | none | `200 {"surveyId","responses","byLanguage":{"en","ar","ur"},"questions":[{"questionId","type","answered","mean","counts","texts"}]}`. `mean` is for ratings, one decimal, rounded half up. `counts` is keyed by rating or option value. `texts` holds the newest 50 written answers. | `404` |

### Public survey link (`/v1/public/surveys`, phase 8)

No session and no CSRF token. A draft or unknown token is `404 survey_unavailable`; nothing shows which of the two it was.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/public/surveys/{token}` | none | `200 {"token","title","status","closesOn","questions"}`. `status` is `closed` when the survey is closed or past its close date. | `404 survey_unavailable` |
| `POST` | `/v1/public/surveys/{token}/responses` | `{"language":"en"\|"ar"\|"ur","answers":{"<questionId>":1..5\|"<option value>"\|"<text>"}}` | `201`, empty body. Stores the language, the answers and the time only. | `422 invalid_answers` with `fields` (question ids that are missing, invalid or unknown; text answers are 2,000 characters at most), `404 survey_unavailable` (also when closed), `429 rate_limited` (30 per client address per 15 minutes) |

### KPIs (`/v1/kpis`, phase 8)

Everyone in the university can read these. Recording values needs the Edit right, and adding a KPI the Administer right. Details: `docs/features/kpis.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/kpis?mine=true\|false&includeRetired=true\|false` | none | `200 [KpiOut]`. `KpiOut` is `{"id","code","name","category","unit","direction","target","frequency","ownerRole","values":[{"period","value","note","recordedBy","recordedAt"}],"latest","onTarget","openFindings","retiredAt"}`. With `mine=true` only KPIs whose `ownerRole` is the caller's role, except that QA Director and University Admin get all. Retired KPIs (phase 11) are left out unless `includeRetired=true`, and always with `mine=true`. | |
| `PATCH` | `/v1/kpis/{id}` | `{"name"?,"category"?,"direction"?,"target"?,"frequency"?,"ownerRole"?}` (phase 11) | `200 KpiOut`. The code and the unit stay. Administer right. Audits `kpiUpdated` with `from` and `to` for each field (a name change is recorded as changed, without the text). | `404 kpi_not_found`, `422`, `403` |
| `POST` | `/v1/kpis/{id}/retire` | none | `200 KpiOut`. Keeps the history; no new values. Administer right. Audits `kpiRetired`. | `404`, `403` |
| `POST` | `/v1/kpis/{id}/restore` | none | `200 KpiOut`. Audits `kpiRestored`. | `404`, `403` |
| `POST` | `/v1/kpis` | `{"code","name","category":"teaching"\|"research"\|"students"\|"governance","unit":"percent"\|"number"\|"ratio","direction":"higher"\|"lower","target","frequency":"monthly"\|"termly"\|"annual","ownerRole"}` | `201 KpiOut`. The code is stored upper case. Audits `kpiCreated`. | `409 kpi_exists`, `422`, `403` |
| `POST` | `/v1/kpis/{id}/values` | `{"period","value","note"?}` | `200 KpiOut`. Replaces the period's value if there is one. Adds a `kpiMeasured` step to every open finding raised from this KPI. Audits `kpiValueRecorded` with the previous value. | `404 kpi_not_found`, `409 kpi_retired`, `422`, `403` |

### Audits, findings and actions (`/v1`, phase 8)

Everyone in the university can read these. Writes need the Edit right, except close and reopen, which need the Approve right. Since phase 11 an audit may name a programme (`programId`); changes to that audit, its findings and their actions need the programme in scope (see Role scoping). The cycle and its rules: `docs/features/audits.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/audits` | none | `200 [{"id","title","scope","kind","plannedOn","leadName","status","findings","openFindings"}]` | |
| `POST` | `/v1/audits` | `{"title","scope"?,"kind":"internal"\|"external","plannedOn","leadName"}` | `201` the audit list. Audits `auditPlanned`. | `422`, `403` |
| `PATCH` | `/v1/audits/{id}` | `{"status"}` | `200` the audit list. Allowed: planned → inProgress → completed. Audits `auditUpdated`. | `409 invalid_transition`, `404 audit_not_found`, `403` |
| `GET` | `/v1/findings` | none | `200 [{"id","code","severity","statement","status","source","sourceLabel","actionsDone","actionsTotal","createdAt"}]`, newest first | |
| `POST` | `/v1/findings` | `{"source":"audit"\|"kpi"\|"survey","sourceId","severity":"major"\|"minor"\|"observation","statement"}` | `201 FindingOut`, with the next code (F-001, …). Audits `findingRaised`. | `404 source_not_found`, `422`, `403` |
| `GET` | `/v1/findings/{id}` | none | `200 FindingOut`: `{"id","code","severity","statement","status","source":{"type","id","label","target","latest","onTarget","measuredSinceRaised"},"rootCause","verificationNote","raisedBy","createdAt","closedBy","closedAt","actions":[ActionOut],"events":[{"kind","detail","actor","at"}]}`. The KPI fields of `source` are null for other sources. `events` is the history, oldest first. | `404 finding_not_found` |
| `PATCH` | `/v1/findings/{id}` | `{"rootCause"?,"severity"?}` | `200 FindingOut`. Audits `findingUpdated`. | `409 finding_closed`, `404`, `403` |
| `POST` | `/v1/findings/{id}/actions` | `{"title","ownerId"?,"ownerName"?,"dueOn"}`: an `ownerId` (phase 11) links an active account, whose name becomes the label and who gets reminder emails; otherwise `ownerName` is a typed label | `201 FindingOut`. Audits `actionAdded`. | `404 owner_not_found` (unknown or suspended account), `409 finding_closed`, `404`, `422`, `403` |
| `GET` | `/v1/action-owners` | none | `200 [{"id","name"}]` (phase 11): the university's accounts that are not suspended, by name. Edit right. | `403` |
| `POST` | `/v1/findings/{id}/close` | `{"note"}` | `200 FindingOut`. Audits `findingClosed`. | `409 actions_open` (none planned, or not all done), `409 effectiveness_not_shown` (KPI finding with no on-target value recorded after it was raised), `409 finding_closed`, `403` |
| `POST` | `/v1/findings/{id}/reopen` | `{"note"}` | `200 FindingOut`. Audits `findingReopened`. | `409 finding_not_closed`, `403` |
| `GET` | `/v1/actions` | none | `200 [ActionOut]`. `ActionOut` is `{"id","findingId","findingCode","title","ownerName","ownerId","dueOn","status":"todo"\|"inProgress"\|"done","evidenceCode","completionNote","completedBy","completedAt","overdue"}`. | |
| `PATCH` | `/v1/actions/{id}` | `{"status"?,"evidenceCode"?,"completionNote"?,"ownerId"?}` (a new owner is reminded again) | `200 FindingOut` of the action's finding. Audits `actionCompleted` when it becomes done, otherwise `actionUpdated`. | `409 evidence_required` (done without an evidence code), `404 evidence_not_found`, `409 finding_closed`, `404 action_not_found`, `422`, `403` |

Since phase 10 (REG-1) the list holds only the framework versions the Super Admin switched on for the university, from its allocated regulators. Universities cannot import: `POST /v1/frameworks` answers `405`. Framework versions are imported per regulator in the console (`POST /v1/platform/regulators/{id}/frameworks`) or by `app.cli import-framework FILE --regulator CODE`.

### Risk register (`/v1/risks`, phase 11)

RSK-1. Plan feature `quality` (`402 feature_not_in_plan` otherwise). Everyone in the university reads; writes need the Edit right. Risks are university-wide (no programme scope). Rules: `docs/features/audits.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/risks` | none | `200 [RiskOut]`: closed last, then highest score, then code. `RiskOut` is `{"id","code","title","description","category","likelihood","impact","score","level","ownerName","ownerId","mitigation","status","reviewOn","reviewDue","findings":[{"id","code","statement","status"}],"createdBy","createdAt","updatedAt"}`. `score` = likelihood × impact; `level` is `low` (1-4), `medium` (5-9), `high` (10-14) or `critical` (15-25); `reviewDue` is true when `reviewOn` has come and the risk is not closed. | |
| `POST` | `/v1/risks` | `{"title","description"?,"category","likelihood":1-5,"impact":1-5,"ownerId"?,"ownerName"?,"mitigation"?,"reviewOn"?}`; `category` is `academic`, `compliance`, `operational`, `financial`, `reputational` or `strategic`; an owner (`ownerId` of an account that is not suspended, or a typed `ownerName`) is required; `title` is stripped and may not be blank (also on `PATCH`) | `201 RiskOut` with the next code (R-001, …), status `open`. Audits `riskAdded` (category, score). | `404 owner_not_found`, `422`, `403` |
| `PATCH` | `/v1/risks/{id}` | any of the create fields, plus `"status"` (`open`, `mitigating`, `accepted`, `closed`) and `"clearReviewOn": true` | `200 RiskOut`. Audits `riskUpdated` with from/to for likelihood, impact, status and category, the names of changed text fields, the review date and the new score; nothing when nothing changed. | `404 risk_not_found`, `404 owner_not_found`, `422`, `403` |
| `PUT` | `/v1/risks/{id}/findings/{findingId}` | none | `200 RiskOut`. Linking twice is harmless. Audits `riskFindingLinked` (finding code). | `404 risk_not_found`, `404 finding_not_found`, `403` |
| `DELETE` | `/v1/risks/{id}/findings/{findingId}` | none | `200 RiskOut`. Audits `riskFindingUnlinked`. | `404 link_not_found`, `404 risk_not_found`, `403` |

### Governance and vendors (`/v1/governance`, phase 10)

Gated by `GOVERNANCE_FEATURE` (`api/app/core/plans.py`; the quality plans today): without it every route answers `402 plan_required`. Everyone signed in can read; External Reviewers do not see meetings whose minutes are drafts. States (review, expiry, overdue) are computed on every read from `api/app/core/windows.py`. Writes audit codes, ids, counts and field names only. Rules: `docs/features/governance.md`, `docs/features/vendors.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/governance/people` | none | `200 [{"id","name"}]`: active and invited accounts, External Reviewers excluded, for linking members and owners. Edit right. | `403` |
| `GET` | `/v1/governance/committees` | none | `200 [CommitteeOut]`: `{"id","name","purpose","cadence":"monthly"\|"quarterly"\|"annual","status":"active"\|"dormant","chairTitle","published","publishedBy","publishedAt","members":[{"id","name","memberRole","hasAccount"}],"meetings","lastMeeting"}` | |
| `POST` | `/v1/governance/committees` | `{"name","purpose","cadence","status","chairTitle"}` | `201 CommitteeOut`. Edit right. Audits `committeeCreated`. | `409 committee_exists` (same name, any case), `422`, `403` |
| `PUT` | `/v1/governance/committees/{id}` | as POST | `200 CommitteeOut`. Edit right. Audits `committeeUpdated`. | `404 committee_not_found`, `409 committee_exists` |
| `DELETE` | `/v1/governance/committees/{id}` | none | `204`. Approve right. Audits `committeeDeleted`. | `409 committee_has_meetings`, `409 committee_has_decisions` |
| `POST` | `/v1/governance/committees/{id}/publish`, `…/unpublish` | none | `200 CommitteeOut`. Approve right. Audits `committeePublished` / `committeeUnpublished`. | `404` |
| `POST` | `/v1/governance/committees/{id}/members` | `{"userId"?,"name"?,"memberRole":"chair"\|"secretary"\|"member"\|"observer"}`; with `userId` the account's name is used | `201 CommitteeOut`. Edit right. Audits `memberAdded`. | `422 user_not_found` (not an account of this university, or suspended), `409 member_exists` |
| `DELETE` | `/v1/governance/committees/{id}/members/{memberId}` | none | `200 CommitteeOut`. Edit right. Audits `memberRemoved`. | `404 member_not_found` |
| `GET` | `/v1/governance/meetings?committeeId=` | none | `200 [MeetingOut]`: `{"id","committeeId","committeeName","heldOn","attendees","minutes","minutesStatus":"draft"\|"approved","createdBy","updatedAt","approvedBy","approvedAt","actions":[ActionOut]}`, newest first | |
| `POST` | `/v1/governance/meetings` | `{"committeeId","heldOn","attendees" (0–500),"minutes" (≤ 20,000)}` | `201 MeetingOut`. Edit right. Audits `meetingCreated`. | `404 committee_not_found`, `422` |
| `PUT` | `/v1/governance/meetings/{id}` | `{"heldOn","attendees","minutes"}` | `200 MeetingOut`. Edit right, draft only. Audits `minutesSaved` (field names and the character count). | `409 minutes_approved`, `404 meeting_not_found` |
| `DELETE` | `/v1/governance/meetings/{id}` | none | `204`. Edit right, draft only; its decisions lose the link. Audits `meetingDeleted`. | `409 minutes_approved` |
| `POST` | `/v1/governance/meetings/{id}/approve` | none | `200 MeetingOut`. Approve right. The minutes become final. Audits `minutesApproved` (action count). | `409 minutes_approved`, `409 minutes_empty` |
| `POST` | `/v1/governance/meetings/{id}/actions` | `{"description","ownerId"?,"ownerName"?,"dueOn"}` | `201 MeetingOut`. Edit right, draft only. Audits `meetingActionAdded`. | `409 minutes_approved`, `422 user_not_found` |
| `GET` | `/v1/governance/actions?overdue=true` | none | `200 [ActionOut]`: `{"id","meetingId","committeeId","committeeName","heldOn","description","ownerName","mine","dueOn","status":"todo"\|"done","overdue","doneBy","doneAt"}`. `overdue=true`: not done and past due (the dashboard). | |
| `PATCH` | `/v1/governance/actions/{id}` | any of `{"description","ownerId","ownerName","dueOn","status"}` | `200 MeetingOut`. `status` alone: the Edit right or the action's linked owner, at any time (audits `meetingActionDone` or `meetingActionUpdated`). Other fields: the Edit right, draft minutes only (audits `meetingActionUpdated`). | `403`, `409 minutes_approved`, `404 action_not_found` |
| `GET` | `/v1/governance/policies` | none | `200 [PolicyOut]`: `{"id","code","title","ownerName","ownerId","category","published","publishedBy","publishedAt","reviewState":"draft"\|"current"\|"reviewDue"\|"overdue","current":VersionOut\|null,"draft":VersionOut\|null,"versions":[VersionOut]}`; `VersionOut` `{"id","version","summary","evidenceCode","reviewDue","status":"draft"\|"approved"\|"superseded","draftedBy","createdAt","approvedBy","approvedAt"}` | |
| `POST` | `/v1/governance/policies` | `{"title","ownerId"?,"ownerName"?,"category","firstVersion":{"version","summary" (≤ 2,000),"evidenceCode"? (EV-…),"reviewDue"}}` | `201 PolicyOut` with code `POL-…`. Edit right. Audits `policyCreated`. | `404 evidence_not_found`, `422` |
| `PUT` | `/v1/governance/policies/{id}` | `{"title","ownerId"?,"ownerName"?,"category"}` | `200 PolicyOut`. Edit right. Audits `policyUpdated`. | `404 policy_not_found` |
| `DELETE` | `/v1/governance/policies/{id}` | none | `204`. Edit right; only a policy never approved. Audits `policyDeleted`. | `409 policy_approved` |
| `POST` | `/v1/governance/policies/{id}/versions` | `{"version","summary","evidenceCode"?,"reviewDue"}` | `201 PolicyOut`. Edit right. Audits `policyVersionDrafted`. | `409 draft_exists`, `409 version_exists`, `404 evidence_not_found` |
| `PUT` | `/v1/governance/policy-versions/{id}` | as above | `200 PolicyOut`. Edit right, draft only. Audits `policyVersionDrafted` (field names). | `409 version_not_draft`, `409 version_exists` |
| `POST` | `/v1/governance/policy-versions/{id}/approve` | none | `200 PolicyOut`. Approve right. The draft is in force; the previous version is superseded. Audits `policyVersionApproved`. | `409 version_not_draft` |
| `POST` | `/v1/governance/policies/{id}/publish`, `…/unpublish` | none | `200 PolicyOut`. Approve right. Audits `policyPublished` / `policyUnpublished`. | `409 policy_not_approved` (publish without a version in force) |
| `GET` | `/v1/governance/decisions` | none | `200 [DecisionOut]`: `{"id","code","committeeId","committeeName","meetingId","meetingDate","decidedOn","summary","rationale","recordedBy","createdAt"}` | |
| `POST` | `/v1/governance/decisions` | `{"committeeId","meetingId"?,"decidedOn","summary" (≤ 1,000),"rationale" (≤ 2,000)}` | `201 DecisionOut` with code `D-…`. Edit right. Audits `decisionRecorded`. | `422 meeting_not_in_committee`, `404 committee_not_found` |
| `PUT` | `/v1/governance/decisions/{id}` | as POST | `200 DecisionOut`. Edit right. Audits `decisionUpdated`. | `404 decision_not_found` |
| `GET` | `/v1/governance/vendors` | none | `200 [VendorOut]`: `{"id","name","service","ownerName","ownerId","risk","dueDiligence":"pending"\|"complete"\|"expired","dueDiligenceOn","dueDiligenceExpiresOn","contractEnd","contractState":"none"\|"active"\|"ending"\|"ended","nextReview","reviewOverdue","notes","updatedAt"}` | |
| `POST` | `/v1/governance/vendors` | `{"name","service","ownerId"?,"ownerName"?,"risk","dueDiligence":"pending"\|"complete","dueDiligenceOn" (required when complete),"contractEnd"?,"nextReview","notes"}` | `201 VendorOut`. Edit right. Audits `vendorAdded`. | `409 vendor_exists`, `422` |
| `PUT` | `/v1/governance/vendors/{id}` | as POST | `200 VendorOut`. Edit right. Audits `vendorUpdated`. | `404 vendor_not_found`, `409 vendor_exists` |
| `DELETE` | `/v1/governance/vendors/{id}` | none | `204`. Approve right. Audits `vendorRemoved`. | `404` |
| `GET` | `/v1/governance/transparency` | none | `200 {"enabled","contact","slug","updatedBy","updatedAt"}` (off until an administrator switches it on) | |
| `PUT` | `/v1/governance/transparency` | `{"enabled","contact"}`; a contact email is required to switch on | `200` as GET. Administer right. Audits `transparencyChanged` (whether it is on and whether the contact changed, never the address). | `422`, `403` |

### Strategy (`/v1/governance/strategy`, phase 11)

GOV-1, under the governance gate (`402 plan_required` without it). Everyone signed in reads; writes need the Edit right. University-wide. Rules: `docs/features/governance.md`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/governance/strategy` | none | `200 [GoalOut]`, active goals first, then by code. `GoalOut` is `{"id","code","title","description","ownerName","ownerId","startsOn","endsOn","status":"active"\|"achieved"\|"dropped","kpis":[{"id","code","name","unit","direction","target","latest","latestPeriod","onTarget","retired"}],"onTarget","measured","createdBy","createdAt","updatedAt"}`. `onTarget` counts linked KPIs meeting their target with their latest value; `measured` those with any value; a KPI's `onTarget` is null until it has a value. | |
| `POST` | `/v1/governance/strategy` | `{"title","description"?,"ownerId"?,"ownerName"?,"startsOn"?,"endsOn"?}`; an owner is required (`ownerId` of an account that is not suspended, or a typed `ownerName`); `endsOn` after `startsOn` | `201 GoalOut` with the next code (G-01, …), status `active`. Audits `goalAdded`. | `404 owner_not_found`, `422`, `403` |
| `PUT` | `/v1/governance/strategy/{id}` | the create fields plus `"status"`, and `"updatedAt"`? (the goal's `updatedAt` as read: send back the string unchanged; a time without a zone is `422`). `"ownerName": ""` without `ownerId` clears the owner. | `200 GoalOut`. Audits `goalUpdated` (status from/to, changed field names); nothing when nothing changed. A goal saved since `updatedAt` is refused. | `409 goal_changed`, `404 goal_not_found`, `404 owner_not_found`, `422`, `403` |
| `PUT` | `/v1/governance/strategy/{id}/kpis/{kpiId}` | none | `200 GoalOut`. Linking twice is harmless. Audits `goalKpiLinked` (KPI code). | `404 goal_not_found`, `404 kpi_not_found`, `403` |
| `DELETE` | `/v1/governance/strategy/{id}/kpis/{kpiId}` | none | `200 GoalOut`. Audits `goalKpiUnlinked`. | `404 link_not_found`, `404 goal_not_found`, `403` |

### Workflows (`/v1/governance/workflows`, phase 11, slice 9)

GOV-1, under the governance gate (`402 plan_required` without it). Everyone signed in reads. `TemplateOut` is `{"id","name","targetType":"evidence"|"policy"|"risk"|"finding"|"course"|"other","steps":[{"name","role"}],"active","runs","createdBy","updatedAt"}`. `RunOut` is `{"id","code","templateId","templateName","targetType","targetCode","title","status":"running"|"approved"|"returned"|"cancelled","currentStep","steps":[{"position","name","role","decision":"approved"|"returned"|null,"decidedBy","note","decidedAt"}],"startedBy","startedById","startedAt","finishedAt","canDecide","canCancel"}`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/governance/workflows/templates` | none | `200 [TemplateOut]`, in use first, then by name | |
| `POST` | `/v1/governance/workflows/templates` | `{"name","targetType","steps":[{"name","role"}] (1-6; role one of qaDirector, dean, programCoordinator, faculty, universityAdmin),"active"?}`; names are stripped and may not be blank (`422`) | `201 [TemplateOut]`. Administer right. Audits `workflowTemplateSaved`. | `409 template_name_taken`, `422`, `403` |
| `PUT` | `/v1/governance/workflows/templates/{id}` | the same | `200 [TemplateOut]`. Running chains keep their copied steps. | `404 template_not_found`, `409 template_name_taken`, `403` |
| `GET` | `/v1/governance/workflows/runs` | `?waiting=true` (steps waiting for the caller), `?status=` | `200 [RunOut]`, running first, newest first | |
| `POST` | `/v1/governance/workflows/runs` | `{"templateId","targetCode" (not for "other"),"courseId"? (course chains: the offering, when the code names several),"title" (stripped, not blank)}` | `201 RunOut` with the next code (WF-001). Edit right. Audits `workflowStarted`. The record must be in the starter's scope; its programme (evidence; a finding from a programme's audit) and course are fixed on the run. A course chain is pinned to one offering the starter changes: `courseId`, or a code that names exactly one. | `404 template_not_found`, `404 target_not_found`, `404 target_not_found` also when the record is outside the starter's change scope (one 404: out-of-scope codes cannot be told from unknown ones), `422 course_offering_required` (fields `courseId`: the code names several offerings the starter changes; send `courseId`), `404 target_not_found` (also a `courseId` that is not an offering of the code), `409 template_inactive`, `403` |
| `POST` | `/v1/governance/workflows/runs/{id}/decision` | `{"decision":"approved"\|"returned","note"?}`; returning needs a `note` that is not blank (`422` with `fields: ["note"]`, also when `note` is left out) | `200 RunOut`. The current step's role only, never the starter, and never someone who decided an earlier step of the same run. The record must be in the person's scope (AUTH-2: the programme of the evidence or of the finding's audit, or the course, fixed on the run at start); out of scope is `404 not_found`, and `canDecide` is false. A course chain migration 0023 could not pin to a course (`legacy_unfixed`, migration 0025) is decided by a QA Director on the step's behalf (audited with `onBehalfOf`); a chain whose course was deleted later keeps its step roles (`403 not_your_step` for anyone else; an administrator cancels it). Approving the last step approves the run; returning ends it. Audits `workflowStepDecided`. | `403 not_your_step`, `404 not_found`, `409 own_workflow`, `409 already_decided`, `409 workflow_finished`, `404 workflow_not_found` |
| `POST` | `/v1/governance/workflows/runs/{id}/cancel` | none | `200 RunOut`. The starter or the Administer right. Audits `workflowCancelled`. | `403`, `409 workflow_finished`, `404 workflow_not_found` |

The bell (`GET /v1/notifications`) adds `workflowWaiting` items (`code` WF-001, `title`, `target` the run id) for running chains whose current step waits for the caller's role, except chains they started or whose record is outside their scope.

### Report builder (`/v1/reports`, phase 11, slice 9)

The Review right (QA Director, Dean, Programme Coordinator); CSRF on every POST, PUT and DELETE. `ReportDefinition` is `{"dataset":"evidence"|"criteria"|"findings"|"actions"|"risks"|"kpis","columns":[1-12 keys],"filters":[{"column","op":"eq"|"ne"|"contains"|"before"|"after"|"min"|"max"|"is","value"}] (0-10),"groupBy"?,"sortBy"?,"sortDesc"?}`. Datasets other than evidence and criteria need the `quality` feature.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/reports/datasets` | none | `200 [{"key","columns":[{"key","type":"text"\|"enum"\|"date"\|"number"\|"bool","options"}],"available"}]` | `403` |
| `POST` | `/v1/reports/run` | `ReportDefinition` | `200 {"dataset","columns","rows":[[cell]] (at most 500),"total","truncated","groups":[{"value","count"}]\|null}`. Evidence follows the caller's programme scope. | `402 plan_required`, `422 report_invalid` with `fields` (`columns:<key>`, `filters:<i>:column\|op\|value`, `groupBy:<key>`, `sortBy:<key>`), `403` |
| `POST` | `/v1/reports/export` | `ReportDefinition` | `200 text/csv` attachment, all matching rows up to 20,000, formula-safe. Audits `dataExported` with target `report:<dataset>`. | as run |
| `GET` | `/v1/reports/saved` | none | `200 [{"id","name","definition","createdBy","createdById","createdAt","updatedAt","canChange"}]`, by name | `403` |
| `POST` | `/v1/reports/saved` | `{"name","definition"}` | `201` the saved report. Audits `reportSaved`. | `409 report_name_taken`, `422 report_invalid`, `403` |
| `PUT` | `/v1/reports/saved/{id}` | `{"name","definition"}` | `200`. The author or the Administer right. Audits `reportSaved`. | `404 report_not_found`, `409 report_name_taken`, `403 forbidden` |
| `DELETE` | `/v1/reports/saved/{id}` | none | `204`. The author or the Administer right. Audits `reportDeleted`. | `404 report_not_found`, `403 forbidden` |

### Moodle connector and attendance (`/v1`, phase 11, slice 10)

`docs/features/moodle-integration.md`. Every route needs the `outcomes` plan feature and CSRF on writes. The connection needs the Administer right; course routes need the Edit right and the course in scope (`404` otherwise). Only enrolled users with a student role (`MOODLE_STUDENT_ROLES`, default `student`) count for marks and activity. A stored token that cannot be decrypted (key changed) is `409 moodle_token_unreadable` on every route that uses it: save the token again. Moodle failures: `422 moodle_token_invalid`, `422 moodle_access_denied`, `422 moodle_unreachable` when the address itself is refused (fields: `address_not_allowed` for an address inside the network, `url_not_https`, `port_not_allowed`, `host_not_allowed`, `url_invalid`), `502 moodle_unreachable` when Moodle cannot be reached (fields: a short reason such as `timeout`, `unreachable` or `http_503`), `502 moodle_error` (fields: Moodle's errorcode). `SyncRunOut` is `{"id","source":"api"|"nightly"|"xml","status":"ok"|"failed","errorCode","rows","students","withoutNumber","skipped":[{"item","reason":"no_idnumber"|"not_convention"|"clo_unknown"|"no_range"|"not_percent"}],"requestedBy","startedAt"}`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/integrations/moodle` | none | `200 {"connected","baseUrl","studentField","siteName","release","missingFunctions","checkedAt","updatedBy"}`; never the token | `403` |
| `PUT` | `/v1/integrations/moodle` | `{"baseUrl":"https://…","token"?,"studentField":"idnumber"\|"username"}` | `200` as GET. Calls `core_webservice_get_site_info` first; nothing is saved if it fails. The token is stored encrypted (purpose `moodle`); omitted keeps the stored one, but only for the same host (a new host needs the token again, so a stored token is never sent elsewhere). Audits `moodleConnected`. | `422 moodle_url_invalid`, `422 moodle_token_required`, Moodle failures, `503 encryption_key_missing` |
| `POST` | `/v1/integrations/moodle/test` | none | `200` as GET, rechecked | `409 moodle_not_connected`, Moodle failures |
| `DELETE` | `/v1/integrations/moodle` | none | `204`; removes the token, every course link and the last-access readings (`lms_activity`), keeps imported marks. Audits `moodleDisconnected`. | `403` |
| `GET` | `/v1/courses/{id}/moodle` | none | `200 {"connected","linked","moodleCourseId","shortName","linkedBy","runs":[SyncRunOut] (latest 10)}` | `404 course_not_found` |
| `PUT` | `/v1/courses/{id}/moodle` | `{"shortName"}` | `200` as GET. Looks the course up with `core_course_get_courses_by_field`. Audits `moodleCourseLinked`. Needs the Review right or a whole-university role as well (Faculty get `403`). One EQMS course per Moodle course. | `403 forbidden`, `409 moodle_course_already_linked`, `404 moodle_course_not_found`, `409 moodle_not_connected`, Moodle failures |
| `DELETE` | `/v1/courses/{id}/moodle` | none | `204` (also when the course was not linked); also removes the course's Moodle activity. Takes the course's lock first, as a pull does, so a pull in progress finishes before it or writes nothing. Audits `moodleCourseUnlinked`. | `404 course_not_found` (unknown, or another university's) |
| `POST` | `/v1/courses/{id}/moodle/preview` | none | `200 {"rows","students","withoutNumber","skipped","assessments":[{"assessment","clo","students"}]}`; writes nothing | `409 moodle_course_not_linked`, `409 moodle_not_connected`, Moodle failures |
| `POST` | `/v1/courses/{id}/moodle/sync` | none | `200 SyncRunOut`. Replaces the course's Moodle marks only when marks were found (otherwise `status "failed"`, `errorCode "no_marks"`); marks imported from a CSV are never removed, and a Moodle mark for the same student, assessment and CLO as a CSV mark is left out (`rows` and `students` count what was stored). Always refreshes last access, also when the course file is approved; then the marks stay and the run is `status "failed"`, `errorCode "course_file_locked"` (checked before the fetch and again after it, under the course's lock, which approval takes too). A disconnect or unlink that commits during the fetch is seen under the same lock: the run is `status "failed"`, `errorCode "moodle_course_not_linked"`, and nothing is written (no last access, no marks). Audits `marksImported` with `details.source "moodle-api"`, except for a pull that changed no mark (every Moodle mark overridden by a CSV mark, and no earlier Moodle mark to remove). A Moodle failure is kept as a failed run, then returned. | as preview, `409 sync_in_progress` (a leftover conflict with another pull) |
| `POST` | `/v1/courses/{id}/marks/moodle-xml` | `{"xml"}` (≤ 2 MB, Moodle's XML grade export with display type Percentage) | `201 SyncRunOut` (`source "xml"`). DOCTYPE and entity declarations are refused. | `422 moodle_xml_invalid`, `409 course_file_locked` |
| `POST` | `/v1/courses/{id}/attendance` | `{"csv"}`: `student_id,sessions,attended` (≤ 1 MB) | `201 {"rows"}`; all or nothing, replaces the course's attendance. Audits `attendanceImported`. | `422 invalid_attendance` (fields `row:<line>:columns\|student_id\|count_invalid\|duplicate`), `422 no_rows` |

Early warnings (`/v1/programs/{id}/early-warnings`) add the flags `lowAttendance` (below 75% in any course, compared exactly; the `attendance` shown is rounded to one decimal) and `inactive` (a linked Moodle course never opened, or not for more than 14 days before the last sync), and per course `attendance`, `lastActive` and `inactive`; `average` is `null` for a course with attendance or activity but no marks.

### Public transparency page (`/v1/public/transparency`, phase 10)

No session. Rate limited to 60 reads per window per client address (the address is not stored).

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/public/transparency/{slug}` | none | `200 {"university","contact","policies":[{"code","title","version","approvedOn"}],"committees":[{"name","purpose","cadence","chairTitle"}]}`: only published policies with a version in force and published committees; no personal names, no accreditation status. | `404 transparency_unavailable` for an unknown slug, a suspended university, a plan without governance or a switched-off page alike; `429 rate_limited` |

### Regulator (`/v1/regulator`, phase 10)

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/regulator` | none | `200 {"regulators":[{"code","name","region","scope","website","isPrimary","documents":[RegulatorDocumentOut],"frameworks":[FrameworkTemplateOut]}],"contactEmail":"info@zircomium.com"}`: the caller's university's allocated regulators, primary first. Any signed-in role. | `401` |
| `GET` | `/v1/regulator/documents/{id}/file` | none | `200` the file (PDF or DOCX) as an attachment | `404 document_not_found` (also for a regulator the university does not have) |

`RegulatorDocumentOut` is `{"id","title","edition","language":"en"|"ar"|"both","fileName","kind","sizeBytes","uploadedAt","superseded"}`. `FrameworkTemplateOut` is `{"id","code","name","body","version","criteriaCount","importedOn"}`.

### Plan (`/v1/plan`, phase 10)

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/plan` | none | `200 {"plan","renewsOn","features","limits":{"maxUsers"\|null,"storageGb"},"usage":{"users","storageBytes"},"invoices":[InvoiceOut],"contactEmail":"info@zircomium.com"}`. Only sent, paid and void invoices; drafts stay in the console. | `401`, `403 forbidden` (needs Administer) |

`InvoiceOut` is `{"id","number","periodStart","periodEnd","amount"` (decimal string)`,"currency","plan","status":"draft"\|"sent"\|"paid"\|"void","issuedOn","dueOn","paidOn","notes","createdAt"}`.

**Plan gates (COM-1).** A route outside the university's plan answers `402 {"error":"plan_required"}`: outcomes and course files need `outcomes`; surveys, KPIs, audits, findings and actions need `quality`; `POST …/evaluate` on frameworks and criteria needs `ai`. A public survey link of a university without `quality` answers `404`. Inviting or reactivating a user beyond the plan answers `402 plan_user_limit`; an upload beyond its storage `402 plan_storage_limit`.

### Pilot readiness (`/v1/pilot`, phase 9)

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/v1/pilot` | none | `200 {"dataMode":"synthetic"\|"real","installationAllowsRealData","universityAccessExpiresOn","approval":null\|{"approvedBy","approverRole","approvedOn","agreementRef","legalReviewRef","securityReviewRef","labelCheckRef","recordedAt"}}`, for the caller's university | `401`, `403 forbidden` (needs Administer) |

The approval, its withdrawal and the university's end date are set only by the operator (`app.cli approve-real-data`, `revoke-real-data`, `set-access-end`; `docs/pilot/README.md`). They audit `realDataApproved`, `realDataRevoked` and `universityAccessChanged`.

### Super Admin console (`/v1/platform`, phase 10)

The zircomium Super Admin's own sign-in and session, separate from every university (REG-1, `docs/features/regulators.md`). The cookie is `__Host-eqms_platform` (`eqms_platform` without HTTPS), HttpOnly, SameSite=Strict. Every route except `link` and `verify` needs it; every write also needs the console's `X-CSRF-Token`. University sessions get `401 unauthenticated`.

| Method | Path | Request | Response | Errors |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/platform/auth/link` | `{"email"}` | `202 {"linkMinutes":15}`, always. An active Super Admin receives `${PUBLIC_URL}/platform/sign-in/verify#token=…`. | `429 rate_limited` |
| `POST` | `/v1/platform/auth/verify` | `{"token","code"}` (6-digit authenticator code) | `200 {"adminId","email","name","csrfToken"}` and `Set-Cookie`. The link is used up, also by a wrong code; a code works once. | `400 link_invalid`, `429` |
| `GET` | `/v1/platform/auth/me` | none | `200 {"adminId","email","name"}` | `401` |
| `POST` | `/v1/platform/auth/csrf` | none | `200` with a new `csrfToken` | `401` |
| `POST` | `/v1/platform/auth/logout` | none (CSRF) | `204`; audits `platformSignedOut` | `401`, `403 csrf_invalid` |
| `GET` | `/v1/platform/regulators` | none | `200 RegulatorOut[]`: `{"id","code","name","region","scope","website","notes","documents","frameworks","universities"}` | |
| `POST` | `/v1/platform/regulators` | `{"code","name","region","scope"?,"website"?,"notes"?}` (code `^[a-z0-9][a-z0-9-]{1,39}$`, website https or empty) | `201 RegulatorOut`; audits `regulatorAdded` | `409 regulator_code_exists`, `422` |
| `GET`, `PATCH` | `/v1/platform/regulators/{id}` | `PATCH`: any of `name`, `region`, `scope`, `website`, `notes` | `200 RegulatorOut`; `PATCH` audits `regulatorUpdated` | `404 regulator_not_found` |
| `POST` | `/v1/platform/regulators/{id}/documents` | multipart: `file` (PDF or DOCX, 20 MB), `title`, `language`, `edition`?, `replaces`? (a current document's id) | `201 RegulatorDocumentOut`; audits `regulatorDocumentAdded` | `413 file_too_large`, `422 file_type_not_allowed` / `file_content_mismatch`, `404` |
| `GET` | `/v1/platform/documents/{id}/file` | none | `200` the file | `404 document_not_found` |
| `POST` | `/v1/platform/regulators/{id}/frameworks` | the framework import JSON (ACC-1) | `201 FrameworkTemplateOut`; audits `frameworkTemplateImported` | `409 framework_version_exists`, `422` |
| `GET` | `/v1/platform/universities` | none | `200 PlatformUniversityOut[]`: `{"id","name","slug","status","accessExpiresOn","plan","planRenewsOn","regulators":[{"regulatorId","code","name","region","isPrimary"}]}` | |
| `POST` | `/v1/platform/universities` | `{"name","slug","primaryRegulatorId","adminEmail","adminName","plan"?}` (default `basic`) | `201 PlatformUniversityOut` with `frameworks`; the primary regulator's newest versions are switched on and the administrator is invited. Audits `universityCreated`, `regulatorAllocated`, `frameworkActivated`, `userInvited`. | `409 slug_exists`, `409 email_unavailable`, `404 regulator_not_found`, `422` |
| `GET` | `/v1/platform/universities/{id}` | none | `200 PlatformUniversityOut` with `frameworks: [{"templateId","regulatorCode","code","name","version","active"}]`, `usage: {"users","storageBytes"}` and `invoices: [InvoiceOut]` (newest first, drafts included) | `404 university_not_found` |
| `PUT` | `/v1/platform/universities/{id}/regulators` | `{"primaryRegulatorId","extraRegulatorIds":[]}` | `200 PlatformUniversityOut`. A removed regulator's framework copies are switched off. Audits `regulatorAllocated` / `regulatorRemoved`. | `402 plan_required` (extras on Basic), `404`, `422` |
| `PUT` | `/v1/platform/universities/{id}/frameworks/{templateId}` | `{"active":true\|false}` | `200 PlatformUniversityOut`. On: copied into the university (or its earlier copy restored); off: hidden, reviews kept. Audits `frameworkActivated` / `frameworkDeactivated`. | `404 framework_not_found`, `409 regulator_not_allocated` |
| `PUT` | `/v1/platform/universities/{id}/plan` | `{"plan","renewsOn"?}` | `200 PlatformUniversityOut`; audits `planChanged` | `409 plan_extras_allocated` (Basic with extras), `404`, `422` |
| `POST` | `/v1/platform/universities/{id}/invoices` | `{"periodStart","periodEnd","amount"` (more than 0, 2 decimals)`,"currency","dueOn"?,"notes"?}` | `201 PlatformUniversityOut` with the new draft first; audits `invoiceCreated` | `404`, `422` |
| `POST` | `/v1/platform/invoices/{id}/send` | none | `200 PlatformUniversityOut`; emails the university's administrators (University Admin, QA Director) and audits `invoiceSent` | `409 invoice_not_draft`, `409 no_billing_contact`, `404 invoice_not_found` |
| `POST` | `/v1/platform/invoices/{id}/paid` | `{"paidOn"}` | `200 PlatformUniversityOut`; audits `invoicePaid` | `409 invoice_not_sent`, `404` |
| `POST` | `/v1/platform/invoices/{id}/void` | none | `200 PlatformUniversityOut`; audits `invoiceVoided` | `409 invoice_closed`, `404` |
| `GET` | `/v1/platform/universities/{id}/sso` | none | `200 SsoConfigOut` or `200 null` when not set up. `SsoConfigOut` is `{"provider","tenant","hostedDomain","issuer","clientId","secretSet","secretSetAt","secretExpiresOn","secretExpiring","domains","endpointHosts","redirectUri","mode","lastSuccessAt","planAllows","updatedBy","updatedAt"}`; never the secret. | `404 university_not_found` |
| `PUT` | `/v1/platform/universities/{id}/sso` | `{"provider":"entra"\|"google"\|"oidc","tenant"?,"hostedDomain"?,"issuer"?,"clientId","clientSecret"?,"secretExpiresOn"?,"domains":[]}`. A blank secret keeps the stored one. | `200 SsoConfigOut` after the discovery document was fetched and checked; the endpoints are frozen. The secret is stored encrypted. Audits `ssoConfigured` (and `ssoSecretChanged` when the secret changes). | `422` `sso_tenant_invalid`, `sso_issuer_invalid`, `sso_issuer_shared`, `sso_issuer_mismatch`, `sso_discovery_failed`, `sso_discovery_incomplete`, `sso_endpoint_not_https`, `sso_endpoint_host`, `sso_algorithm_unsupported`, `sso_hosted_domain_required`, `sso_secret_required`; `409 sso_domain_taken`; `404` |
| `PUT` | `/v1/platform/universities/{id}/sso/mode` | `{"mode":"off"\|"optional"\|"required"}` | `200 SsoConfigOut`; audits `ssoModeChanged` | `402 plan_required` (not Off without `sso`), `409 sso_not_proven` (Required before one successful sign-in), `404 sso_not_configured` |
| `DELETE` | `/v1/platform/universities/{id}/sso` | none | `204`; the setup and its domains are deleted, people's links kept. Audits `ssoRemoved`. | `404 sso_not_configured` |
| `GET` | `/v1/platform/activity` | none | `200 [{"id","at","actor","action","target"}]`: the 200 newest audit entries with no university (Super Admin sign-ins, catalogue changes) | |

## Implemented endpoints (web)

### `/api/v1/*` (same-origin API proxy)

`app/api/v1/[...path]/route.ts` forwards browser calls to the API's `/v1/*`. It drops hop-by-hop headers, every `x-forwarded-*`, `forwarded` and `x-real-ip` header, and any caller-sent `x-proxy-secret` or `x-proxy-client-ip`. It then adds `x-proxy-secret`, and sets `x-proxy-client-ip` from the last `X-Forwarded-For` entry, which Caddy appended. Responses keep their status, body and every `Set-Cookie`. When `API_URL` or `PROXY_SECRET` is not configured (demo mode) it returns `503 {"error":"api_unavailable"}`. When the API cannot be reached or takes longer than 15 s it returns `502` with the same body.

### `GET /api/health`

Public health probe (architecture 2.9), served by web from `app/api/health/route.ts`. It returns `200 {"status":"ok","web":"ok","api":"ok","database":"ok"}`, or `503` with `"status":"degraded"` and `"unavailable"` for whichever part is down. It never reveals versions, hosts or error details. Responses are `Cache-Control: no-store`.



## Public pages

| Route | Access | Data source |
| --- | --- | --- |
| `/sign-in` | Public. Invite-only sign-in by emailed link (AUTH-1), or the university's own sign-in for a configured domain (AUTH-3). | `POST /api/v1/auth/sso/discover`, `POST /api/v1/auth/link` |
| `/sign-in/verify` | Public. Redeems the link token from the URL fragment. | `POST /api/v1/auth/verify` |
| `/sign-in/sso-refused` | Public. Where a refused university sign-in lands; `?reason=` is one of five words, anything else shows `generic` (AUTH-3). | none |
| `/respond/[token]` | Public. Survey respondents, no sign-in. | `GET /v1/public/surveys/{token}` (server-side); answers to `/api/v1/public/surveys/{token}/responses` |
| `/platform/sign-in`, `/platform/sign-in/verify` | Public. Super Admin sign-in: link, then authenticator code (REG-1). | `POST /api/v1/platform/auth/link`, `…/verify` |
| `/pricing` | Public. The three plans and "Ask for a quote" by email; no prices (COM-1). | `PLAN_LIMITS` in `lib/constants.ts` |
| `/transparency/[slug]` | Public. No login. A university's page, off until its administrator switches it on: published policies in force, published committees (chair's title, no names) and a contact email; no accreditation status (GOV-1). Unknown or switched off: 404. | `GET /v1/public/transparency/{slug}` (server-side) |
| `/transparency` | Redirects to `/pricing` (the old global page read sample frameworks). | none |

## Internal pages and their data functions

All internal pages sit under the `(app)` route group and read data through `lib/services/*`. Each service is an async function so that a database client can fill it without changing the pages.

| Route | Module | Service functions |
| --- | --- | --- |
| `/dashboard` | Dashboard | Signed in: `/api/v1/kpis?mine=true`, `/api/v1/findings`, `/api/v1/actions` (quality), `/api/v1/governance/actions?overdue=true` (governance). Other cards: `getDashboardData()` (empty) |
| `/accreditation` | Accreditation | Signed in: `/api/v1/frameworks` (the versions switched on for the university). Signed out: empty state |
| `/accreditation/[frameworkId]` | Accreditation | Signed in only (404 otherwise): `/api/v1/frameworks/{id}`, `POST …/evaluate`; the self-study tab uses `/api/v1/frameworks/{id}/self-study` and `/api/v1/criteria/{id}/self-study…` |
| `/accreditation/[frameworkId]/[criterionId]` | Criterion review | Signed in only: `/api/v1/criteria/{id}`, `POST …/evaluate`, `POST …/reviews` (AI-2, AI-3) |
| `/evidence` (`?id=EV-001` opens a record) | Evidence library | Signed in: `/api/v1/evidence`, `/api/v1/frameworks`. Demo: client store, starting empty |
| `/outcomes` | Outcomes OBE | Signed in: `/api/v1/programs`, `/api/v1/programs/{id}`, `/api/v1/clos/…`, `/api/v1/courses/{id}/marks`. Signed out: empty state |
| `/academics` | Academics | Signed in: `/api/v1/programs`, `/api/v1/programs/{id}` and its `curriculum`, `questions`, `rubrics`, `early-warnings`; `/api/v1/faculty`, `/api/v1/faculty/me`. Signed out: empty state |
| `/course-files` (`?id=` opens a file) | Course files | Signed in: `/api/v1/course-files…`. Signed out: empty state |
| `/course-files/[id]/print` | Course file export | `/api/v1/course-files/{id}`; print or save as PDF |
| `/audits` (`?finding=<id>` opens a finding) | Audits and actions | Signed in: `/api/v1/audits`, `/api/v1/findings…`, `/api/v1/actions…`. Signed out: empty state |
| `/surveys` | Surveys | Signed in: `/api/v1/surveys…`. Signed out: empty state |
| `/kpis` | KPIs | Signed in: `/api/v1/kpis…`. Signed out: empty state |
| `/governance` (`?tab=minutes`, `policies`, `decisions`, `publicPage`) | Governance | Signed in: `/api/v1/governance/committees`, `…/meetings`, `…/policies`, `…/decisions`, `…/transparency`, `…/people` (Edit right). Signed out: empty state |
| `/vendors` | Vendors | Signed in: `/api/v1/governance/vendors`, `…/people` (Edit right). Signed out: empty state |
| `/admin` (`?tab=plan` opens Plan and billing) | Administration (QA Director, University Admin) | Signed in: `/api/v1/users`, `/api/v1/audit-log` (filters, paging), `/api/v1/exports/*`, `/api/v1/plan`. Demo: client store (`users`, `auditLog`) |
| `/admin/invoices/[id]/print` | A sent invoice laid out for printing (phase 11) | `/api/v1/plan` |
| `/settings` | Settings | Profile and university from the session; preferences in the browser |

| `/regulator` | Regulator (every role, read-only) | Signed in: `/api/v1/regulator`, document downloads from `/api/v1/regulator/documents/{id}/file` |

The Super Admin console lives outside `(app)`, under `app/platform/(console)/`. Its layout checks `GET /v1/platform/auth/me` on the server and sends anyone without a console session to `/platform/sign-in`. Pages: `/platform/universities`, `/platform/universities/[id]`, `/platform/regulators`, `/platform/regulators/[id]`, `/platform/activity`, all reading `/api/v1/platform/*` through `features/platform/api.ts` (its own CSRF token).

## Planned endpoints

These are not implemented. They describe the shape a backend should expose once a database is connected. Each resource is scoped to the caller's role.

| Method | Path | Purpose | Role |
| --- | --- | --- | --- |

Conventions for these endpoints:
- Errors use the same shape as the implemented route: `{ "error": "<code>" }`, with `fields` for validation errors.
- Lists are unpaginated for now. Add cursor pagination before any dataset grows beyond a few hundred rows.
- Every write that changes access or governance records must also create an `AuditEntry`.
