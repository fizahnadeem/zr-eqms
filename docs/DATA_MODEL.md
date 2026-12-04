# EQMS Data Model

This document describes the entities used by the EQMS frontend (paths are relative to `frontend/`) and the database tables built so far. Users, sign-in and the audit log (phase 3), evidence, its extracted text and imported frameworks (phase 4), embeddings, AI verdicts and human reviews (phase 5), and records of carried-out data deletions (phase 6) are in the database. Every other module has no data source yet: its `lib/services/<module>.ts` returns empty lists, so the screen shows the empty state. No sample records ship in the app; the types below describe the shapes those modules will use. Per-feature details live in `docs/features/`.

Conventions:
- Dates are ISO strings (`YYYY-MM-DD`) unless noted. Timestamps are ISO 8601 strings.
- IDs are opaque strings.
- Enumerations are string unions in each module's `types.ts`.
- Bilingual text uses `LocalizedText` (`{ en, ar? }`). Module labels live in `lib/i18n/`.

## Database (phases 2 to 6)

PostgreSQL 17 with pgvector. Migrations are in `api/migrations/` and are the only way the schema changes (rule 3.3). The full description is in `docs/features/platform.md`.

| Table | Tenant | Key columns | Notes |
| --- | --- | --- | --- |
| `universities` | is the tenant | `id`, `name`, `slug`, `status` (`active`, `suspended`), `access_expires_at` | The demo seed is `demo` ("Al Noor University (sample)"). An inactive or expired university blocks sign-in for all its users. |
| `users` | yes | `email` (unique across universities, lowercase), `name`, `role` (one of the six `RoleId`s), `program`, `status` (`invited`, `active`, `suspended`), `access_expires_at`, `last_login_at` | Phase 3. `access_expires_at` limits External Reviewer access. |
| `login_tokens` | via user | `token_hash` (SHA-256), `user_id`, `expires_at`, `used_at` | Phase 3. Single-use sign-in links. The token itself is never stored. |
| `user_sessions` | via user | `token_hash`, `csrf_hash`, `user_id`, `last_seen_at`, `expires_at`, `revoked_at` | Phase 3. Server-side sessions: idle limit 60 minutes, absolute limit 12 hours. |
| `jobs` | yes | `kind`, `status` (`queued`, `running`, `done`, `failed`), `payload`, `result`, `attempts`, `max_attempts`, `run_after`, `error_code` | The worker's queue. Payloads carry identifiers only. |
| `llm_usage` | yes | `job_id`, `provider`, `model`, `task`, `input_tokens`, `output_tokens`, `latency_ms`, `success`, `error_code` | One row per model call, whether it succeeds or fails. |
| `frameworks` | yes | `code`, `name`, `body`, `version`, `imported_by` | Phase 4. One row per imported version; (`university_id`, `code`, `version`) is unique. |
| `criteria` | yes | `framework_id`, `code`, `standard`, `title`, `weight`, `position`, `embedding`, `embedding_model` | Phase 4. Belongs to its framework by (`university_id`, `framework_id`). Vector added in phase 5. |
| `documents` | yes | `code` (`EV-001`, unique per university), `title`, `type`, `program`, `owner_name`, `expires_on`, `expiry_reminded_for`, `created_by` | Phase 4. An evidence record. `expiry_reminded_for` (phase 6) is the expiry date a reminder email was sent for. |
| `document_versions` | yes | `document_id`, `version`, `file_name`, `kind`, `size_bytes`, `sha256`, `storage_key`, `uploaded_by_label`, `note`, `status` (`queued`, `processing`, `ready`, `failed`), `error_code`, `language`, `scanned`, `page_count`, `char_count`, `redaction_count`, `processed_at`, `analysis_status`, `analysis_error`, `extraction`, `analysed_at` | Phase 4. `storage_key` is a random path in the files volume. Phase 5 adds the AI analysis state and its structured extraction (AI-1). |
| `chunks` | yes | `version_id`, `ordinal`, `page`, `text`, `embedding` (`vector(768)`), `embedding_model` | Phase 4. Written by the worker: normalized text with personal identifiers removed. Vectors added in phase 5; only vectors from the current model are compared. |
| `evidence_links` | yes | `document_id`, `criterion_id`, `status` (`suggested`, `accepted`, `rejected`), `source` (`ai`, `manual`), `confidence`, `decided_by`, `decided_at` | Phase 4. One file links to many criteria (EVD-2); (`document_id`, `criterion_id`) is unique. |
| `verdicts` | yes | `criterion_id`, `status`, `suggested_status`, `verified`, `quote`, `rationale`, `confidence`, `document_id`, `chunk_id`, `page`, `passages`, `provider`, `model`, `job_id` | Phase 5. One row per evaluation (AI-2), written by the worker. Deleted with the document or chunk it cites. |
| `criterion_reviews` | yes | `criterion_id`, `verdict_id`, `decision` (`accepted`, `changed`, `rejected`), `final_status`, `ai_status`, `note`, `reviewer_id`, `reviewer_label`, `reviewer_role` | Phase 5. Append-only human decisions (AI-3); the latest sets the criterion's status. `verdict_id` is set to null if the verdict is deleted. |
| `deletion_requests` | yes | `user_id` (no foreign key: the user is gone), `role`, `documents_deleted`, `files_deleted`, `requested_at`, `completed_at`, `backups_clear_by` | Phase 6. One row per carried-out "Delete my data" (EVD-3). Identifiers and counts only, no name or email. |
| `audit_log` | yes | `actor_id`, `actor_label`, `action`, `target_type`, `target_id`, `details` | Append-only for every service role. `action` uses the frontend's `AUDIT_ACTIONS` names. `university_id` may be null only for operator actions with no tenant (`universityDeleted`). Only `erase_user()` may rewrite `actor_label`, to "Deleted user". |

`erase_user(user_id)` (migration 0005) is a `SECURITY DEFINER` function owned by `eqms_owner` and executable by `eqms_app`. Inside the caller's university only, it deletes the documents the person created (cascading to versions, chunks, vectors, links and verdicts), replaces their name in `audit_log`, `criterion_reviews` and `document_versions.uploaded_by_label`, deletes the user row (cascading to sign-in links and sessions) and returns the file keys to remove. A whole university is erased by the operator command `delete-university` (`ON DELETE CASCADE` from `universities`, then its files folder).

Tenant tables carry `university_id` (FK, `ON DELETE CASCADE`) and a row-level security policy that matches `current_setting('app.university_id')`. The API (`eqms_app`), sign-in (`eqms_auth`) and worker (`eqms_worker`) roles own no tables, so the policy always applies to them. `eqms_auth` alone may read `users` across universities, to find an address at sign-in. `login_tokens` and `user_sessions` are reachable only by `eqms_auth`. Phase 4 and 5 tables reference their parent by (`university_id`, `id`), so even a foreign key, which bypasses row-level security, cannot join two universities' rows.

## Access control

Roles are defined in `lib/permissions.ts` (`RoleId`): `qaDirector`, `dean`, `programCoordinator`, `faculty`, `externalReviewer`, `universityAdmin`. Rights are `canEdit`, `canApprove`, `canReview` (AI verdicts) and `canAdminister` (QA Director and University Admin). Components read them through `usePermissions()`.

## Accreditation (`features/accreditation/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Framework` | `id`, `name`, `body`, `version`, `importedOn`, `criteria: Criterion[]` | One accreditation framework with its imported standards version (ACC-1). |
| `Criterion` | `id`, `standard`, `title`, `status: CriterionStatus`, `weight`, `evidenceIds: string[]`, `gap: string \| null` | `CriterionStatus` is `met`, `partial` (partly met), `missing` or `unclear` (ACC-2). `evidenceIds` references `EvidenceItem.id`. |
| `VerdictSuggestion` | `criterionId`, `suggested`, `evidenceId`, `page`, `quote`, `sourceText`, `rationale`, `confidence` | AI verdict. If `quote` is not found word for word in `sourceText`, the verdict is treated as `unclear` (AI-2). |
| `CriterionReview` | `criterionId`, `decision: 'accepted' \| 'changed' \| 'rejected'`, `finalStatus`, `note`, `reviewer: RoleId`, `at` | Human decision on a verdict (AI-3). Accepted and changed reviews override `Criterion.status`. |
| `SelfStudySection` | `key` (criterion id), `content`, `status: 'draft' \| 'approved'`, `updatedAt` | Self-study narrative per criterion. |
| `ReviewFinding` | `id`, `criterionId`, `severity: 'major' \| 'minor' \| 'observation'`, `text` | Mock reviewer findings (ACC-4). |

## Outcomes OBE (`features/outcomes/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `PeoStatement` | `code`, `statement` | Programme educational objective. |
| `PloOutcome` | `code`, `statement`, `target`, `attainment`, `bloom` | Programme learning outcome. |
| `CloOutcome` | `id`, `courseCode`, `code`, `statement`, `contributions: Partial<Record<PloCode, ContributionLevel>>` | Course learning outcome. `ContributionLevel` is `0` to `3`. |
| `CourseAttainment` | `courseCode`, `values: Partial<Record<PloCode, number>>` | Attainment per course and PLO. |
| `AttainmentTrendPoint` | `term`, `attainment` | Trend across terms. |
| `MarkRow` | `studentId`, `courseCode`, `assessment`, `cloCode`, `markPercent` | Imported assessment marks. Student IDs are pseudonymised. |
| `MarksImportRecord` | `id`, `rowCount`, `importedAt` | Import audit record. |

## Academics (`features/academics/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `CurriculumVersion` | `id`, `program`, `version`, `status: CurriculumStatus`, `effectiveFrom`, `changes`, `approvals: CurriculumApproval[]` | `CurriculumStatus` is `draft`, `submitted` or `approved`. |
| `CurriculumApproval` | `id`, `step`, `approver`, `date?`, `done` | Approval step. `date` is present once the step is done. |
| `BankQuestion` | `id`, `course`, `text`, `bloom: BloomLevel`, `status: QuestionStatus`, `author` | Question bank item. `BloomLevel` is one of the six Bloom levels. |
| `Rubric` | `id`, `course`, `title`, `criteria: RubricCriterion[]` | Criterion weights sum to 100 per rubric. |
| `RubricCriterion` | `id`, `name`, `weight` | |
| `FacultyProfile` | `id`, `name`, `rank`, `researchOutputs`, `teachingHours`, `policyHours`, `advisees` | Workload summary. |
| `EarlyWarning` | `id`, `studentCode`, `program`, `flags: StudentFlag[]`, `gpaTrend`, `attendance`, `advisor` | Students are identified by `studentCode` only. Names are not shown in this view. |

## Course files (`features/course-files/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `CourseFile` | `id`, `code`, `title`, `program`, `instructor`, `checklist: ChecklistItem[]`, `outcomes: CourseOutcome[]`, `report: CourseReport` | One course file. |
| `ChecklistItem` | `id`, `label`, `required`, `done` | |
| `CourseOutcome` | `code`, `description`, `attainment` | |
| `CourseReport` | `status: CourseReportStatus`, `narrative`, `sources: string[]` | `CourseReportStatus` is `empty`, `drafted` or `approved`. |

## Evidence library (`features/evidence/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `EvidenceItem` | `id`, `title`, `type: EvidenceType`, `program`, `fileName`, `sizeKb`, `owner`, `expiresOn: string \| null`, `uploadedAt`, `processing`, `processingError?`, `language: DocumentLanguage \| null`, `scanned`, `pageCount?`, `tags: CriterionTag[]`, `versions: EvidenceVersion[]` | `expiresOn` drives `ExpiryState` (`none`, `valid`, `expiring` within 30 days, `expired`). `processing` is `queued`, `processing`, `ready` or `failed`. `language` is `en`, `ar` or `mixed`. |
| `EvidenceType` | (union) | One of `policy`, `minutes`, `survey`, `syllabus`, `courseReport`, `dataset`, `certificate`, `other`. |
| `CriterionTag` | `id`, `criterionId` (criterion code), `status: TagStatus`, `confidence`, `criterionTitle?`, `framework?`, `source?` | `TagStatus` is `suggested`, `accepted` or `rejected`. Suggested tags are confirmed by a person. |
| `EvidenceVersion` | `version`, `uploadedAt`, `uploadedBy`, `note` | |
| `EvidenceInput` | `title`, `type`, `program`, `fileName`, `sizeKb`, `owner`, `expiresOn`, `note` | Payload for creating an evidence item. Allowed files: PDF, DOCX, XLSX, JPG, PNG, TIFF up to 20 MB. |

## Audits and actions (`features/audits/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `AuditEvent` | `id`, `title`, `auditor`, `date`, `status: AuditStatus`, `scope` | `AuditStatus` is `scheduled`, `in-progress` or `closed`. |
| `Checklist` | `id`, `title`, `owner`, `items: ChecklistItem[]` | |
| `Finding` | `id`, `title`, `severity: FindingSeverity`, `status: FindingStatus`, `owner`, `dueDate`, `aiRootCause`, `timeline: TimelineEntry[]` | `aiRootCause` is a suggestion. A person confirms it before the finding is closed. |
| `Risk` | `id`, `title`, `likelihood` (1–5), `impact` (1–5), `owner`, `mitigation` | Risk score is likelihood multiplied by impact. |

## Surveys (`features/surveys/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Survey` | `id`, `token`, `title: LocalizedText`, `audience`, `status: SurveyStatus`, `closesOn`, `questions: SurveyQuestion[]` | `token` is the public response identifier. Only `open` surveys accept responses. |
| `SurveyQuestion` | `id`, `type: QuestionType`, `prompt: LocalizedText`, `options: SurveyOption[]`, `required` | `QuestionType` is `rating`, `single` or `text`. |
| `SurveyResponse` | `id`, `surveyId`, `submittedAt`, `answers: Record<questionId, number \| string>` | Stored answers are not linked to a person. |
| `ThemeInsight` | `surveyId`, `theme`, `mentions`, `sentiment`, `quote` | |
| `DistributionStat` | `surveyId`, `channel`, `sent`, `opened`, `completed` | |

## KPIs (`features/kpis/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Kpi` | `id`, `name: LocalizedText`, `category`, `unit`, `owner`, `frequency`, `direction`, `target`, `benchmark`, `trend: TrendPoint[]` | `direction` is `higher` or `lower` and sets whether a value is on target. |
| `KpiQuestion` | `id`, `prompt`, `summary`, `chartUnit`, `chart: ChartPoint[]` | Survey-backed KPI questions shown as charts. |

## Governance (`features/governance/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Committee` | `id`, `name`, `purpose`, `chair`, `cadence`, `nextMeeting`, `status`, `members: CommitteeMember[]` | `cadence` is `monthly`, `quarterly` or `annual`. |
| `Meeting` | `id`, `committeeId`, `date`, `attendees`, `minutesStatus`, `actions: MeetingAction[]` | `minutesStatus` is `draft` or `approved`. |
| `MeetingAction` | `id`, `description`, `owner`, `due`, `done` | |
| `Policy` | `id`, `title`, `owner`, `version`, `reviewDue`, `approvedOn` | |
| `PolicyWithReview` | extends `Policy` with `reviewState` | Computed by `policyReviewState` in `features/governance/utils.ts`: `current`, `reviewDue` or `overdue`. |
| `Decision` | `id`, `committeeId`, `date`, `summary`, `rationale` | |

## Vendors (`features/vendors/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Vendor` | `id`, `name`, `service`, `owner`, `risk: VendorRisk`, `dueDiligence: DueDiligenceStatus`, `contractEnd`, `nextReview` | `VendorRisk` is `low`, `medium` or `high`. `DueDiligenceStatus` is `complete`, `pending` or `expired`. |

## Dashboard (`features/dashboard/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Insight` | `id`, `title`, `sourceCode`, `sourceLabel` | Suggested insight. `InsightStatus` is `open`, `accepted` or `dismissed`. |
| `ProgramScore` | `program`, `attainment` | |
| `DeadlineEvent` | `id`, `date`, `title`, `kind: 'deadline' \| 'visit'` | |
| `OverdueAction` | `id`, `title`, `dueOn`, `owner` | |

## Administration (`features/admin/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `AdminUser` | `id`, `name`, `email`, `role: RoleId`, `program`, `status: AdminUserStatus`, `lastActive` | `AdminUserStatus` is `active`, `invited` or `suspended`. |
| `AuditEntry` | `id`, `at`, `actor`, `action: AuditAction`, `target` | Append-only. `AuditAction` lists every audited write (31 types in `features/admin/types.ts`). |

## Relationships

- `Criterion.evidenceIds` → `EvidenceItem.id`
- `CriterionTag.criterionId` → `Criterion.id`
- `Committee.id` ← `Meeting.committeeId` and `Decision.committeeId`
- `Survey.id` ← `SurveyResponse.surveyId`, `ThemeInsight.surveyId`, `DistributionStat.surveyId`
- `CloOutcome.courseCode` → `CourseFile.code`
- `MarkRow.cloCode` → `CloOutcome.code`

## Persistence status

Signed in, users, the audit log, evidence, imported frameworks, AI verdicts and reviews come from the database through the API. Every other module, and the whole app in demo mode, keeps mutable state in the client store (`lib/store/eqms-store.ts`), saved in `localStorage` under `eqms.store.v2` so edits survive reloads in that browser. Every store write goes through `updateAudited`, which appends an `AuditEntry`. The store starts empty. Settings, Privacy and data, Reset demo data clears it.
