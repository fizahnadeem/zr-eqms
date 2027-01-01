# EQMS Data Model

This document describes the entities used by the EQMS frontend (paths are relative to `frontend/`) and the database tables built so far. Users, sign-in and the audit log (phase 3), evidence, its extracted text and imported frameworks (phase 4), embeddings, AI verdicts and human reviews (phase 5), records of carried-out data deletions (phase 6), and programmes, outcomes, marks and course files (phase 7) are in the database. Every other module has no data source yet: its `lib/services/<module>.ts` returns empty lists, so the screen shows the empty state. No sample records ship in the app; the types below describe the shapes those modules will use. Per-feature details live in `docs/features/`.

Conventions:
- Dates are ISO strings (`YYYY-MM-DD`) unless noted. Timestamps are ISO 8601 strings.
- IDs are opaque strings.
- Enumerations are string unions in each module's `types.ts`.
- Bilingual text uses `LocalizedText` (`{ en, ar? }`). Module labels live in `lib/i18n/`.

## Database (phases 2 to 11)

PostgreSQL 17 with pgvector. Migrations are in `api/migrations/` and are the only way the schema changes (rule 3.3). The full description is in `docs/features/platform.md`.

| Table | Tenant | Key columns | Notes |
| --- | --- | --- | --- |
| `universities` | is the tenant | `id`, `name`, `slug`, `status` (`active`, `suspended`), `access_expires_at`, `real_data_since`, `plan` (`basic`, `pro`, `enterprise`), `plan_renews_on` | The demo seed is `demo` ("Al Noor University (sample)"). An inactive or expired university blocks sign-in for all its users. End dates are stored as the next midnight UTC after the last day. `real_data_since` (phase 9) is set while a written approval is in force. `plan` (phase 10, COM-1) changes only through `set_university_plan()`; new rows default to `basic`, rows before migration 0011 became `enterprise`. |
| `users` | yes | `email` (unique across universities, lowercase), `name`, `role` (one of the six `RoleId`s), `program`, `status` (`invited`, `active`, `suspended`), `access_expires_at`, `access_reminded_for`, `last_login_at`, `sso_subject` | Phase 3. `sso_subject` (phase 10, AUTH-3) is the identity provider's stable ID (`sub:…`, or `oid:…` for Entra), unique per university, set at the first single sign-on and cleared by an administrator. `access_expires_at` limits access; since phase 9 External Reviewers always have one (30 days by default, 90 at most). `access_reminded_for` is the end a reminder email was sent for, so each end is reminded once. |
| `login_tokens` | via user | `token_hash` (SHA-256), `user_id`, `expires_at`, `used_at` | Phase 3. Single-use sign-in links. The token itself is never stored. |
| `user_sessions` | via user | `token_hash`, `csrf_hash`, `user_id`, `last_seen_at`, `expires_at`, `revoked_at`, `method` | Phase 3. Server-side sessions: idle limit 60 minutes, absolute limit 12 hours, or 8 for single sign-on. `method` (phase 10) is `link` or `sso`. |
| `jobs` | yes | `kind`, `status` (`queued`, `running`, `done`, `failed`), `payload`, `result`, `attempts`, `max_attempts`, `run_after`, `error_code` | The worker's queue. Payloads carry identifiers only. |
| `llm_usage` | yes | `job_id`, `provider`, `model`, `task`, `input_tokens`, `output_tokens`, `latency_ms`, `success`, `error_code` | One row per model call, whether it succeeds or fails. `job_id` is empty for the assistant (tasks `assist` and `draft`, phase 11), which stores nothing else. |
| `frameworks` | yes | `code`, `name`, `body`, `version`, `imported_by`, `template_id`, `active` | Phase 4. One row per version the university uses; (`university_id`, `code`, `version`) is unique. Since phase 10 a copy of a regulator's `framework_templates` row (`template_id`, set null if the template is deleted), made when the Super Admin switches it on. `active = false` hides it and its criteria from the university (restrictive policy `in_use`); its reviews stay. |
| `criteria` | yes | `framework_id`, `code`, `standard`, `title`, `weight`, `position`, `embedding`, `embedding_model`, `active` | Phase 4. Belongs to its framework by (`university_id`, `framework_id`). Vector added in phase 5. `active` follows its framework (phase 10). |
| `documents` | yes | `code` (`EV-001`, unique per university), `title`, `type`, `program`, `owner_name`, `expires_on`, `expiry_reminded_for`, `created_by` | Phase 4. An evidence record. `expiry_reminded_for` (phase 6) is the expiry date a reminder email was sent for. |
| `document_versions` | yes | `document_id`, `version`, `file_name`, `kind`, `size_bytes`, `sha256`, `storage_key`, `uploaded_by_label`, `note`, `status` (`queued`, `processing`, `ready`, `failed`), `error_code`, `language`, `scanned`, `page_count`, `char_count`, `redaction_count`, `processed_at`, `analysis_status`, `analysis_error`, `extraction`, `analysed_at`, `ocr_skipped_pages` | Phase 4. `storage_key` is a random path in the files volume. Phase 5 adds the AI analysis state and its structured extraction (AI-1). Migration 0027 (AI review): `ocr_skipped_pages` (≥ 0, default 0), typed-on-picture pages left without OCR once the scanned-page budget is spent. |
| `chunks` | yes | `version_id`, `ordinal`, `page`, `text`, `embedding` (`vector(768)`), `embedding_model` | Phase 4. Written by the worker: normalized text with personal identifiers removed. Vectors added in phase 5; only vectors from the current model are compared. |
| `evidence_code_counters` | yes | `university_id` (primary key), `last_number` | Migration 0024: the highest EV number ever given in the university, so a deleted record's code is never given again. `eqms_app` may select, insert and update. |
| `evidence_links` | yes | `document_id`, `criterion_id`, `status` (`suggested`, `accepted`, `rejected`), `source` (`ai`, `manual`), `confidence`, `decided_by`, `decided_at` | Phase 4. One file links to many criteria (EVD-2); (`document_id`, `criterion_id`) is unique. |
| `verdicts` | yes | `criterion_id`, `status`, `suggested_status`, `verified`, `quote`, `rationale`, `confidence`, `document_id`, `chunk_id`, `page`, `passages`, `provider`, `model`, `job_id`, `flags`, `chunks_embedded`, `chunks_pending` | Phase 5. One row per evaluation (AI-2), written by the worker. Deleted with the document or chunk it cites. Migration 0026 (AI review M2, M5): `flags` (why the quote check held the verdict back: `quote_not_found`, `quote_too_short`, `quote_no_content`, `instruction_like`; default empty) and the evidence chunks with and without a vector when the verdict was made (default 0/0, coverage unknown). |
| `criterion_reviews` | yes | `criterion_id`, `verdict_id`, `decision` (`accepted`, `changed`, `rejected`), `final_status`, `ai_status`, `note`, `reviewer_id`, `reviewer_label`, `reviewer_role` | Phase 5. Append-only human decisions (AI-3); the latest sets the criterion's status. `verdict_id` is set to null if the verdict is deleted. |
| `deletion_requests` | yes | `user_id` (no foreign key: the user is gone), `role`, `documents_deleted`, `files_deleted`, `requested_at`, `completed_at`, `backups_clear_by` | Phase 6. One row per carried-out "Delete my data" (EVD-3). Identifiers and counts only, no name or email. |
| `programs` | yes | `code` (unique per university), `name`, `pass_threshold` | Phase 7. One programme with its outcomes (OBE-1). |
| `peos` | yes | `program_id`, `code`, `statement`, `position` | Phase 7. |
| `plos` | yes | `program_id`, `code`, `statement`, `bloom`, `target`, `peo_codes`, `position` | Phase 7. |
| `courses` | yes | `program_id`, `code`, `title`, `term`, `instructor`, `position` | Phase 7. One row per offering; (`program_id`, `code`, `term`) is unique. |
| `clos` | yes | `course_id`, `code`, `statement`, `target`, `position` | Phase 7. |
| `clo_plo_links` | yes | `clo_id`, `plo_id`, `level` (1–3) | Phase 7. The mapping matrix; no row means not mapped. |
| `mark_imports` | yes | `course_id`, `row_count`, `student_count`, `imported_by`, `imported_by_label`, `source` | Phase 7. Import history, kept when marks are replaced. Migration 0023: `source` (`csv`, `moodle-api`, `moodle-nightly`, `moodle-xml`); a CSV import replaces every mark of the course, a Moodle pull only Moodle's. |
| `marks` | yes | `course_id`, `import_id`, `clo_id`, `student_ref`, `assessment`, `mark_percent` (`numeric(5,2)`) | Phase 7. `student_ref` is an HMAC of the student ID; the ID itself is never stored. |
| `course_files` | yes | `course_id` (unique), `report_status` (`empty`, `drafted`, `approved`), `narrative`, `sources`, `approved_by`, `approved_by_label`, `approved_at` | Phase 7 (CRS-1). Approval locks the file and the course's marks. Phase 11 (migration 0018) adds `reopened_by_label`, `reopened_at`, `reopen_note`: the last time an approver reopened the approved file, and why. Migration 0023 adds `reopened_by`. |
| `course_file_items` | yes | `course_file_id`, `item_key`, `required`, `done`, `done_by`, `done_by_label`, `done_at`, `position` | Phase 7. The 10-item checklist. `evidence_code` (phase 11) names the evidence record that shows the item. |
| `self_study_sections` | yes | `criterion_id` (unique), `content` (20,000 characters at most), `citations` (codes), `status` (`draft`, `approved`), `updated_by`, `updated_by_label`, `updated_at`, `approved_by`, `approved_by_label`, `approved_at` | Phase 8 (ACC-3). Saving changed text after approval returns it to draft. |
| `surveys` | yes | `token` (unique, unguessable), `title` (`{en, ar, ur}`), `audience`, `status` (`draft`, `open`, `closed`), `closes_on`, `questions` (JSON), `created_by` | Phase 8 (SUR-1). Questions change only while the survey is a draft. |
| `survey_responses` | yes | `survey_id`, `language` (`en`, `ar`, `ur`), `answers` (JSON), `submitted_at` | Phase 8. Anonymous: no person, address or session is stored. |
| `kpis` | yes | `code` (unique per university), `name`, `category`, `unit` (`percent`, `number`, `ratio`), `direction` (`higher`, `lower`), `target` (`numeric(12,2)`), `frequency`, `owner_role`, `position`, `retired_at` | Phase 8 (KPI-1). `retired_at` (phase 11): a retired KPI keeps its values, takes no new ones, and is left out of lists unless asked for. |
| `kpi_values` | yes | `kpi_id`, `period`, `value` (`numeric(12,2)`), `note`, `recorded_by`, `recorded_by_label`, `recorded_at`, `position` | Phase 8. (`kpi_id`, `period`) is unique; recording a period again replaces its value. |
| `quality_audits` | yes | `title`, `scope`, `kind` (`internal`, `external`), `planned_on`, `lead_name`, `status` (`planned`, `inProgress`, `completed`), `created_by` | Phase 8 (AUD-1). |
| `findings` | yes | `code` (`F-001`, unique per university), `source` (`audit`, `kpi`, `survey`), `audit_id` / `kpi_id` / `survey_id`, `severity`, `statement`, `root_cause`, `status` (`open`, `actionPlanned`, `verifying`, `closed`), `verification_note`, `raised_by`, `raised_by_label`, `closed_by`, `closed_by_label`, `closed_at` | Phase 8. A check constraint requires the reference that matches `source`. Its sources are not deleted from the app, so those foreign keys do not cascade. The status is set by the service from the actions, never by hand. |
| `corrective_actions` | yes | `finding_id`, `title`, `owner_name`, `due_on`, `status` (`todo`, `inProgress`, `done`), `evidence_code`, `completion_note`, `completed_by`, `completed_by_label`, `completed_at` | Phase 8. `done` needs an `evidence_code` that exists in `documents`. Phase 11 adds `owner_id` (an account of the same university; set null if the account is deleted, the `owner_name` label stays) and `reminded_for` (the due date a reminder email was sent for, so each due date is reminded once). |
| `finding_events` | yes | `finding_id`, `seq` (identity, the order), `kind`, `detail` (JSON), `actor_id`, `actor_label`, `at` | Phase 8. The closing-the-loop history. Kinds: `raised`, `rootCause`, `severity`, `actionAdded`, `actionUpdated`, `kpiMeasured`, `closed`, `reopened`. |
| `risks` | yes | `code` (`R-001`, unique per university), `title`, `description`, `category` (`academic`, `compliance`, `operational`, `financial`, `reputational`, `strategic`), `likelihood` and `impact` (1-5, checked), `owner_name`, `owner_id`, `mitigation`, `status` (`open`, `mitigating`, `accepted`, `closed`), `review_on`, `created_by`, `created_by_label`, `created_at`, `updated_at` | Phase 11 (RSK-1, migration 0019). The score and level are computed by the API, not stored. `owner_id` and `created_by` reference `users` by (`university_id`, id) with `ON DELETE SET NULL` on the user column only. |
| `strategic_goals` | yes | `code` (`G-01`, unique per university), `title`, `description`, `owner_name`, `owner_id`, `starts_on`, `ends_on` (after `starts_on` when both are set), `status` (`active`, `achieved`, `dropped`), `created_by`, `created_by_label`, `created_at`, `updated_at` | Phase 11 (GOV-1 strategy, migration 0020). Progress is computed by the API from linked KPIs, not stored. `owner_id` and `created_by` reference `users` by (`university_id`, id) with `ON DELETE SET NULL` on the user column only. |
| `strategic_goal_kpis` | yes | `goal_id`, `kpi_id` (primary key both), `created_at` | Phase 11. Composite keys (`university_id`, …) with `ON DELETE CASCADE` on both sides. |
| `saved_reports` | yes | `name` (unique per university), `dataset`, `definition` (JSON: columns, filters, grouping, sort), `created_by`, `created_by_label`, `created_at`, `updated_at` | Phase 11 slice 9 (report builder, migration 0021). Rows of a report are never stored. |
| `workflow_templates` | yes | `name` (unique per university), `target_type` (`evidence`, `policy`, `risk`, `finding`, `course`, `other`), `steps` (JSON: 1-6 of `{name, role}`), `active`, `created_by`, `created_by_label`, `created_at`, `updated_at` | Phase 11 slice 9 (configurable workflows). Deactivated, never deleted. |
| `workflow_runs` | yes | `code` (`WF-001`, unique per university), `template_id` (composite key), `template_name`, `target_type`, `target_code`, `title`, `status` (`running`, `approved`, `returned`, `cancelled`), `current_step`, `started_by`, `started_by_label`, `started_at`, `finished_at`, `program_id`, `course_id`, `legacy_unfixed` | Phase 11 slice 9. No `DELETE` for the app. Migration 0023: programme and course of the record, for the scope check on decisions. Migration 0025: `legacy_unfixed` (boolean, default false), a course chain 0023 could not pin to one course. |
| `workflow_run_steps` | yes | `run_id`, `position` (primary key both), `name`, `role`, `decision` (`approved`, `returned` or empty), `decided_by`, `decided_by_label`, `note`, `decided_at` | Phase 11 slice 9. Copied from the template when a run starts. Composite key to the run with `ON DELETE CASCADE`. |
| `risk_findings` | yes | `risk_id`, `finding_id` (primary key both), `created_at` | Phase 11. Composite keys (`university_id`, …) with `ON DELETE CASCADE` on both sides. |
| `academic_terms` | yes | `name` (unique per university, matches `courses.term`), `starts_on`, `ends_on` (after `starts_on` when set) | Phase 11 (migration 0018). Term dates, so trends and reports order terms by date; terms without dates sort last by name. |
| `curriculum_versions` | yes | `program_id`, `version` (unique per programme), `effective_from`, `changes`, `status` (`draft`, `submitted`, `approved`), `return_note`, `created_by`, `created_by_label`, `submitted_at`, `approved_at` | Phase 10 (ACD-1). Approved when its last step is done; approved versions are final. |
| `curriculum_steps` | yes | `version_id`, `position` (unique per version), `name`, `done_by`, `done_by_label`, `done_at` | Phase 10. The approval chain, completed in order; returning a version clears it. |
| `bank_questions` | yes | `course_id`, `clo_id` (a CLO of that course), `text` (4,000 characters at most), `bloom`, `marks` (1-100), `status` (`draft`, `reviewed`, `approved`), `author_id`, `author_label`, `reviewed_by`, `reviewed_by_label`, `approved_by`, `approved_by_label`, `updated_at` | Phase 10. Exam content: never in logs or the audit log, hidden from External Reviewers. |
| `rubrics` | yes | `course_id`, `title`, `criteria` (JSON: `name`, `weight`, `cloId`, `description`; weights add up to 100), `updated_by`, `updated_by_label`, `updated_at` | Phase 10. |
| `faculty_profiles` | yes | `user_id` (unique, `ON DELETE CASCADE`), `rank`, `qualification`, `specialisation`, `teaching_hours` (`numeric(4,1)`, 0-80), `workload_limit` (default 12, set by administrators), `advisees`, `research` (JSON: `title`, `year`, `kind`), `updated_at` | Phase 10. One per account, written by its owner. |
| `real_data_approvals` | yes | `approved_by`, `approver_role`, `approved_on`, `agreement_ref`, `legal_review_ref`, `security_review_ref`, `label_check_ref`, `notes`, `recorded_at`, `revoked_at`, `revoked_reason` | Phase 9 (requirement 1.6). Written by the operator only (`approve-real-data`, `revoke-real-data`); `eqms_app` may only read it. At most one row with `revoked_at` null per university (unique partial index). Withdrawn rows are kept. |
| `regulators` | no (catalogue) | `code` (unique), `name`, `region`, `scope`, `website`, `notes` | Phase 10 (REG-1). Kept by the Super Admin. A university session reads only its allocated regulators (`allocated_reads`). |
| `regulator_documents` | no (catalogue) | `regulator_id`, `title`, `edition`, `language` (`en`, `ar`, `both`), `file_key`, `file_name`, `kind` (`pdf`, `docx`), `size_bytes`, `sha256`, `uploaded_by_label`, `created_at`, `superseded_at` | Phase 10. A rule document in the files volume (`regulators/<id>/…`). A replaced edition keeps its row with `superseded_at` set. |
| `framework_templates` | no (catalogue) | `regulator_id` (`RESTRICT`), `code`, `name`, `body`, `version`, `created_at` | Phase 10. A regulator's framework version; (`code`, `version`) is unique. |
| `criterion_templates` | no (catalogue) | `template_id`, `code`, `standard`, `title`, `weight`, `position` | Phase 10. |
| `university_regulators` | yes | `regulator_id` (`RESTRICT`), `is_primary`, `allocated_at` | Phase 10. Primary key (`university_id`, `regulator_id`); one primary per university (unique partial index). Written only in Super Admin sessions. |
| `platform_admins` | no | `email` (unique), `name`, `totp_secret`, `status`, `last_login_at`, `last_totp_step` | Phase 10. The zircomium Super Admins, created by the operator (`add-platform-admin`). `totp_secret` is encrypted (`enc1:…`, migration 0014; security review O-7). Only `eqms_auth` can reach the three `platform_*` tables. `last_totp_step` stops a code being used twice. |
| `platform_login_tokens` | no | `token_hash`, `admin_id`, `expires_at`, `used_at` | Phase 10. Single-use links; a wrong code uses the link up. |
| `sso_configs` | yes | `provider` (`entra`, `google`, `oidc`), `tenant`, `hosted_domain`, `issuer`, `client_id`, `client_secret_enc`, `secret_set_at`, `secret_expires_on`, `secret_reminded_days`, `endpoints` (frozen JSON), `mode` (`off`, `optional`, `required`), `last_success_at`, `updated_by_label`, `updated_at` | Phase 10 (AUTH-3, migration 0015). One per university. Written only by a Super Admin session (`platform_all`). University sessions read every column except `client_secret_enc` (column grants). `eqms_auth` reads it and updates only `last_success_at`. `client_secret_enc` is AES-256-GCM (`enc1:…`), bound to the university. |
| `sso_domains` | yes | `domain` (primary key, unique across universities) | Phase 10. The email domains that offer single sign-on. |
| `sso_logins` | yes | `state_hash` (primary key), `browser_hash`, `nonce_hash`, `verifier`, `expires_at` (10 minutes), `used_at` | Phase 10. Started sign-ins, claimed once. Only `eqms_auth` can reach it; rows older than a day are purged. |
| `platform_sessions` | no | `token_hash`, `csrf_hash`, `admin_id`, `last_seen_at`, `expires_at`, `revoked_at` | Phase 10. Console sessions, same limits as university sessions. |
| `invoices` | yes | `number` (`INV-000001`, from `invoice_number_seq`, unique), `period_start`, `period_end`, `amount` (`numeric(12,2)`, more than 0), `currency` (USD, PKR, SAR, AED, GBP, QAR, OMR, EUR), `plan`, `status` (`draft`, `sent`, `paid`, `void`), `issued_on`, `due_on`, `paid_on`, `notes`, `created_by_label` | Phase 10 (COM-1). Written only in Super Admin sessions (`platform_all`); university sessions read rows that are not drafts (`tenant_reads`). |
| `committees` | yes | `name` (unique, case ignored), `purpose`, `cadence` (`monthly`, `quarterly`, `annual`), `status` (`active`, `dormant`), `chair_title`, `published`, `published_by`, `published_by_label`, `published_at` | Phase 10 (GOV-1). The public page shows `chair_title`, never a name. |
| `committee_members` | yes | `committee_id`, `user_id` (optional account), `name`, `member_role` (`chair`, `secretary`, `member`, `observer`), `position` | Phase 10. |
| `meetings` | yes | `committee_id`, `held_on`, `attendees`, `minutes` (20,000 characters at most), `minutes_status` (`draft`, `approved`), `approved_by`, `approved_by_label`, `approved_at` | Phase 10. Approved minutes are final; corrections go in the next meeting's minutes (the operator can reopen them, see `docs/features/governance.md`). Minutes text never goes in logs or the audit log. External Reviewers see approved minutes only. |
| `meeting_actions` | yes | `meeting_id`, `description`, `owner_name`, `owner_id`, `due_on`, `status` (`todo`, `done`), `done_by`, `done_by_label`, `done_at` | Phase 10. |
| `policies` | yes | `code` (`POL-001`, unique), `title`, `owner_name`, `owner_id`, `category`, `created_by`, `created_by_label`, published fields | Phase 10. Publishable only with an approved version in force. |
| `policy_versions` | yes | `policy_id`, `version` (unique per policy), `summary`, `evidence_code` (an existing evidence code, optional), `review_due`, `status` (`draft`, `approved`, `superseded`), `drafted_by`, `drafted_by_label`, `approved_by`, `approved_by_label`, `approved_at` | Phase 10. At most one draft and one approved version per policy (unique partial indexes); approving a draft supersedes the current one. |
| `decisions` | yes | `code` (`DEC-001`, unique), `committee_id`, `meeting_id` (optional, same university), `decided_on`, `summary`, `rationale`, `recorded_by`, `recorded_by_label`, `updated_at` | Phase 10. Deleting a meeting clears `meeting_id`. |
| `vendors` | yes | `name` (unique, case ignored), `service`, `owner_name`, `owner_id`, `risk` (`low`, `medium`, `high`), `due_diligence` (`pending`, `complete`), `due_diligence_on` (required when complete), `contract_end`, `next_review`, `notes`, `updated_at` | Phase 10. "Expired" due diligence (more than 12 months old) and the contract state (ending within 90 days) are computed by the API from `api/app/core/windows.py`. |
| `transparency_settings` | yes | `enabled` (off by default), `contact` (required when enabled), `updated_by`, `updated_by_label`, `updated_at` | Phase 10. One row per university. The public page `/transparency/{slug}` reads it with the university found by a plain lookup of `universities.slug`; an unknown slug and a switched-off page give the same 404. |
| `colleges` | yes | `code` (unique per university, case ignored), `name` | Phase 11 (AUTH-2, migration 0016). A Dean's scope is the programmes of their college. |
| `user_programs` | yes | `user_id`, `program_id` (primary key both) | Phase 11. A Programme Coordinator's programmes. Composite keys (`university_id`, …) with `ON DELETE CASCADE` on both sides. |
| `audit_log` | yes | `actor_id`, `actor_label`, `action`, `target_type`, `target_id`, `details` | Append-only for every service role. `action` uses the frontend's `AUDIT_ACTIONS` names. `university_id` may be null only for actions with no tenant: `universityDeleted` (operator), and since phase 10 Super Admin sign-ins and catalogue changes, which the console's Activity page reads (`platform_reads`). Only `erase_user()` may rewrite `actor_label`, to "Deleted user". |

**Strategy (phase 11, migration 0020).** Tables `strategic_goals` and `strategic_goal_kpis`, row-level security, grants for `eqms_app` without `DELETE` on goals. Delete my data replaces the person's name in `strategic_goals.owner_name` and `created_by_label`.

**Report builder and workflows (phase 11 slice 9, migration 0021).** Tables `saved_reports`, `workflow_templates`, `workflow_runs`, `workflow_run_steps`, row-level security; `eqms_app` may delete saved reports only. Delete my data replaces the person's name in `saved_reports.created_by_label`, `workflow_templates.created_by_label`, `workflow_runs.started_by_label` and `workflow_run_steps.decided_by_label`. Audit actions added: `reportSaved`, `reportDeleted`, `workflowTemplateSaved`, `workflowStarted`, `workflowStepDecided`, `workflowCancelled` (145 in all).

**QA pass fixes (phase 11, migration 0024).** `evidence_code_counters` (row-level security like every tenant table): the next evidence code is one more than the higher of `last_number` and the highest code still in use, under the existing per-university advisory lock; filled from the codes in use when the migration ran (numbers freed by a deletion before it cannot be known). No new audit actions.

**Workflow on-behalf decisions (phase 11, migration 0025, Oscar L-2).** `workflow_runs.legacy_unfixed` is true for the course chains migration 0023 left without a course (backfill: every course chain with no `course_id` when 0025 runs; since 0023 every new course chain is pinned). Only these are decided by a QA Director on the step's behalf. A chain whose course is deleted later (`course_id` cleared by `ON DELETE SET NULL`) keeps its step roles and programme; an administrator cancels it if nobody can decide it. Chosen over refusing to delete a course with running chains: the app has no course deletion (courses go only with their university, by cascade), so a guard would be a database trigger that also has to let the cascade through, while a flag covers every path. No new audit actions.

**Databases that ran an earlier 0023 (local stacks only).** Migration 0023 was changed after it was first written and before it was released, so a local database that ran the first version is at 0023 without its later steps: finding chains have no `program_id`, mark import sources were filled with the old one-minute window, and of two links to one Moodle course the later one was removed instead of the earlier. Alembic does not run 0023 again. Rebuild the database (remove the stack's database volume and start the stack again), or run in it, as the owner role, the finding step `UPDATE workflow_runs r SET program_id = a.program_id FROM findings f JOIN quality_audits a ON a.university_id = f.university_id AND a.id = f.audit_id WHERE r.target_type = 'finding' AND f.university_id = r.university_id AND upper(f.code) = r.target_code;` and the statement `MARK_SOURCE_BACKFILL` from `api/migrations/versions/0023_qa_fixes.py`, then link any Moodle course again by hand if the wrong link was kept. The VM never ran the first version.

**QA and security review fixes (phase 11, migration 0023).** `course_files.reopened_by`, `workflow_runs.program_id` and `workflow_runs.course_id` are optional references by (`university_id`, `id`) with `ON DELETE SET NULL (column)`, as in migration 0016. `reopened_by` is the account that last reopened the file, so Delete my data replaces `reopened_by_label`; Delete my data also replaces `courses.instructor` (the copied name) where `instructor_id` is the person, before `erase_user()` clears the id. `program_id` and `course_id` on a run are the record's programme and course, fixed at start (filled for existing runs from the target code when it names one record: evidence, a finding from a programme's audit, a course code with one offering); a decision needs them in the person's scope (AUTH-2). New course chains are always pinned to one offering (`courseId`); a course chain left without a course is decided by a QA Director on the step's behalf (from migration 0025, only the chains flagged `legacy_unfixed`). `mark_imports.source` (`csv`, `moodle-api`, `moodle-nightly`, `moodle-xml`, check constraint; backfill: the latest import of each course takes the source of the newest successful sync run of that course that started after the import's `created_at`, with no fixed window: `moodle-api`, `moodle-nightly` or `moodle-xml` from the run's `api`, `nightly` or `xml`): a Moodle pull deletes only marks whose import came from Moodle. `moodle_course_links` has `uq_moodle_course_links_moodle_course` (`university_id`, `moodle_course_id`); the migration keeps the latest link (`linked_at`, the current term) to each Moodle course, removes the others, printing each (university, course, Moodle course) from a plain `SELECT` before the delete because alembic hides NOTICEs (a NOTICE is still raised for psql), and downgrade does not restore them. No new audit actions.

**Moodle connector and LMS signals (phase 11 slice 10, migration 0022).** Tables `moodle_connections` (primary key `university_id`; `base_url`, `token_enc` AES-GCM with purpose `moodle` bound to the university and listed in `services/secrets.py`, `student_field` idnumber or username, `site_name`, `release`, `missing_functions`, `checked_at`, `updated_by`/`updated_by_label`), `moodle_course_links` (course to Moodle course id and short name, `linked_by`/`linked_by_label`), `moodle_sync_runs` (source api, nightly or xml; status ok or failed; `error_code`; `rows`, `students`, `without_number`; `skipped` grade item names and reasons; `requested_by`/`requested_by_label`), `lms_activity` (course, `student_ref`, `last_access_on`, `read_on`) and `attendance_records` (course, `student_ref`, `sessions`, `attended`), row-level security on all, composite foreign keys to the course. Student numbers are never stored: `student_ref` is the same keyed reference as `marks`. `eqms_app` may update sync runs only to relabel names. Delete my data replaces the person's name in the three label columns. `mark_imports.imported_by` is null for the nightly sync. Audit actions added: `moodleConnected`, `moodleDisconnected`, `moodleCourseLinked`, `moodleCourseUnlinked`, `attendanceImported` (150 in all).

**Risk register (phase 11, migration 0019).** Tables `risks` and `risk_findings`, with row-level security and grants for `eqms_app` (no `DELETE` on `risks`: a closed risk stays as the record). Delete my data replaces the person's name in `risks.owner_name` and `risks.created_by_label`, and since this migration also in `corrective_actions.owner_name` for actions they owned by account.

**Workflow completions (phase 11, migration 0018).** `course_file_items.evidence_code`; `course_files.reopened_by_label`, `reopened_at`, `reopen_note`; `kpis.retired_at`; `corrective_actions.owner_id` (references `users` by (`university_id`, `owner_id`), `ON DELETE SET NULL (owner_id)`) and `reminded_for`; and the new `academic_terms` table with row-level security and grants for `eqms_app`.

**Privacy (phase 11, migration 0017).** `users.notification_prefs` (JSONB, `{}` means the defaults) holds a person's email choices. `eqms_auth` gained `DELETE` on `login_tokens`, `user_sessions`, `platform_login_tokens` and `platform_sessions` for the daily purge (`purge-sign-ins`: rows a day after they expired or were ended).

**Role scoping columns (phase 11, migration 0016).** Each is optional, references its parent by (`university_id`, `id`), and becomes null when the parent is deleted (`ON DELETE SET NULL (column)`): `users.college_id` (a Dean's college), `programs.college_id`, `courses.instructor_id` (the account that teaches the course; Faculty scope), `documents.program_id` (the programme an evidence record is filed under; null is university-wide) and `quality_audits.program_id` (the programme audited; null is university-wide). The migration filled `documents.program_id` where the free-text `program` matched exactly one programme's code or name, and `courses.instructor_id` where the imported `instructor` name matched exactly one account's name. Who sees what is in `docs/features/auth-and-roles.md`.

`erase_user(user_id)` (migration 0005) is a `SECURITY DEFINER` function owned by `eqms_owner` and executable by `eqms_app`. Inside the caller's university only, it deletes the documents the person created (cascading to versions, chunks, vectors, links and verdicts), replaces their name in `audit_log`, `criterion_reviews` and `document_versions.uploaded_by_label`, deletes the user row (cascading to sign-in links and sessions) and returns the file keys to remove. Since phases 7 and 8, `services/privacy.py` also replaces the person's name in `mark_imports`, `self_study_sections`, `kpi_values`, `findings`, `corrective_actions` and `finding_events`, in the same transaction. A whole university is erased by the operator command `delete-university` (`ON DELETE CASCADE` from `universities`, then its files folder).

Tenant tables carry `university_id` (FK, `ON DELETE CASCADE`) and a row-level security policy that matches `current_setting('app.university_id')`. The API (`eqms_app`), sign-in (`eqms_auth`) and worker (`eqms_worker`) roles own no tables, so the policy always applies to them. `eqms_auth` alone may read `users` across universities, to find an address at sign-in. `login_tokens` and `user_sessions` are reachable only by `eqms_auth`. Phase 4 to 8 tables reference their parent by (`university_id`, `id`), so even a foreign key, which bypasses row-level security, cannot join two universities' rows.

Super Admin requests (phase 10) run as `eqms_app` with `app.platform = 'on'` and, for one university's page, its `app.university_id`. Catalogue tables and `university_regulators` allow everything to such sessions (`platform_all`); university sessions only read. `eqms_app` gained column-level `INSERT (name, slug)` on `universities` and `UPDATE (active)` on `frameworks` and `criteria` for this.

`set_university_plan(university, plan, renews_on)` (migration 0011) is a `SECURITY DEFINER` function executable by `eqms_app`. It refuses unless `app.platform = 'on'`, so only a Super Admin session can change a plan; `eqms_app` has no `UPDATE` on `universities.plan`.

`survey_university(token)` (migration 0008) is a `SECURITY DEFINER` function executable by `eqms_app`. It returns the university of a survey that is not a draft, and nothing else. The public response page has no session, so it learns the university this way and then works under row-level security like any other request.

## Access control

Roles are defined in `lib/permissions.ts` (`RoleId`): `qaDirector`, `dean`, `programCoordinator`, `faculty`, `externalReviewer`, `universityAdmin`. Rights are `canEdit`, `canApprove`, `canReview` (AI verdicts) and `canAdminister` (QA Director and University Admin). Components read them through `usePermissions()`. Since phase 11 the API also limits Deans, Programme Coordinators and Faculty to their college, programmes or courses (`api/app/services/scope.py`, `GET /v1/me/scope`); see `docs/features/auth-and-roles.md`.

## Accreditation (`features/accreditation/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Framework` | `id`, `name`, `body`, `version`, `importedOn`, `criteria: Criterion[]` | One accreditation framework with its imported standards version (ACC-1). |
| `Criterion` | `id`, `standard`, `title`, `status: CriterionStatus`, `weight`, `evidenceIds: string[]`, `gap: string \| null` | `CriterionStatus` is `met`, `partial` (partly met), `missing` or `unclear` (ACC-2). `evidenceIds` references `EvidenceItem.id`. |
| `VerdictSuggestion` | `criterionId`, `suggested`, `evidenceId`, `page`, `quote`, `sourceText`, `rationale`, `confidence` | AI verdict. If `quote` is not found word for word in `sourceText`, the verdict is treated as `unclear` (AI-2). |
| `CriterionReview` | `criterionId`, `decision: 'accepted' \| 'changed' \| 'rejected'`, `finalStatus`, `note`, `reviewer: RoleId`, `at` | Human decision on a verdict (AI-3). Accepted and changed reviews override `Criterion.status`. |
| `MockReviewResult` | `frameworkId`, `criteria`, `major`, `minor`, `observation`, `ready`, `findings: MockReviewCriterion[]` | Mock reviewer (ACC-4, phase 11), from `GET /v1/frameworks/{id}/mock-review`. `MockReviewCriterion` is `criterionId`, `code`, `standard`, `title`, `severity`, `questions: ReviewQuestion[]`; a `ReviewQuestion` is `rule: ReviewRule`, `severity`, `codes`. The words come from the dictionary (`accreditation.review.questions`). |

## Outcomes OBE (`features/outcomes/types.ts`)

Shapes of the phase 7 API (`api/app/schemas/outcomes.py`). Attainment is a percentage with one decimal, or `null` when there are no marks.

| Entity | Key fields | Notes |
| --- | --- | --- |
| `ProgramSummary` | `id`, `code`, `name`, `courseCount` | |
| `ProgramDetail` | `id`, `code`, `name`, `passThreshold`, `peos`, `plos`, `courses: CourseOffering[]`, `trend: TrendPoint[]` | |
| `PeoStatement` | `code`, `statement` | Programme educational objective. |
| `PloOutcome` | `id`, `code`, `statement`, `bloom`, `target`, `peos`, `attainment`, `attained` | Programme learning outcome with programme attainment. |
| `CloOutcome` | `id`, `code`, `statement`, `target`, `contributions: Partial<Record<string, ContributionLevel>>`, `students`, `attainment`, `attained` | Course learning outcome. `ContributionLevel` is `0` to `3`. |
| `CourseOffering` | `id`, `code`, `title`, `term`, `instructor`, `clos`, `ploAttainment`, `lastImport`, `marksRows`, `students` | One course in one term. |
| `TrendPoint` | `term`, `attainment`, `plos` | Mean of the term's course PLO figures. |
| `MarkRow` | `studentId`, `courseCode`, `assessment`, `cloCode`, `markPercent` | A parsed CSV row, used for the local preview only. |
| `MarksImportResult` | `rows`, `students`, `course` | |
| `MarkProblem` | (union) | Reasons for a refused row: `columns`, `student_id`, `course_mismatch`, `assessment`, `clo_unknown`, `mark_invalid`, `duplicate`. |

## Academics (`features/academics/types.ts`)

Matches `api/app/schemas/academics.py` (phase 10, ACD-1). Early warnings are computed from `marks`, not stored.

| Entity | Key fields | Notes |
| --- | --- | --- |
| `CurriculumVersion` | `id`, `programId`, `version`, `effectiveFrom`, `changes`, `status: CurriculumStatus`, `current`, `returnNote`, `createdBy`, `steps: CurriculumStep[]` | `current`: the approved version in force today. |
| `CurriculumStep` | `name`, `done`, `doneBy`, `doneAt` | Done in order. |
| `BankQuestion` | `id`, `courseId`, `courseCode`, `cloId`, `cloCode`, `text`, `bloom`, `marks`, `status: QuestionStatus`, `authorId`, `author`, `reviewedBy`, `approvedBy` | `QuestionStatus` is `draft`, `reviewed` or `approved`. |
| `Rubric` | `id`, `courseId`, `courseCode`, `title`, `criteria: RubricCriterion[]` | Weights add up to 100. |
| `RubricCriterion` | `name`, `weight`, `cloId`, `cloCode`, `description` | |
| `FacultyProfile` | `userId`, `name`, `role`, `exists`, `rank`, `qualification`, `specialisation`, `teachingHours`, `workloadLimit`, `advisees`, `research`, `courses: TaughtCourse[]` | `courses`: offerings whose instructor is the person's name. |
| `EarlyWarning` | `code` (`S-` and 8 characters), `flags: WarningFlag[]`, `level`, `courses`, `terms` | `WarningFlag` is `failedCourse`, `missedAssessment` or `fallingMarks`; never a student name or ID. |

## Course files (`features/course-files/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `CourseFileSummary` | `id` (the course offering's id), `code`, `title`, `term`, `program`, `instructor`, `itemsDone`, `itemsTotal`, `requiredRemaining`, `reportStatus` | `CourseReportStatus` is `empty`, `drafted` or `approved`. |
| `CourseFileDetail` | the summary plus `items: ChecklistItem[]`, `outcomes: CourseOffering`, `narrative`, `sources`, `approvedBy`, `approvedAt` | |
| `ChecklistItem` | `key: ChecklistKey`, `required`, `done`, `doneBy`, `doneAt` | 10 keys, 8 required. |
| `ReportDraft` | `narrative`, `sources` | A draft built from fixed sentences, not stored until saved. |

## Evidence library (`features/evidence/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `EvidenceItem` | `id`, `title`, `type: EvidenceType`, `program`, `fileName`, `sizeKb`, `owner`, `expiresOn: string \| null`, `uploadedAt`, `processing`, `processingError?`, `language: DocumentLanguage \| null`, `scanned`, `pageCount?`, `tags: CriterionTag[]`, `versions: EvidenceVersion[]` | `expiresOn` drives `ExpiryState` (`none`, `valid`, `expiring` within 30 days, `expired`). `processing` is `queued`, `processing`, `ready` or `failed`. `language` is `en`, `ar` or `mixed`. |
| `EvidenceType` | (union) | One of `policy`, `minutes`, `survey`, `syllabus`, `courseReport`, `dataset`, `certificate`, `other`. |
| `CriterionTag` | `id`, `criterionId` (criterion code), `status: TagStatus`, `confidence`, `criterionTitle?`, `framework?`, `source?` | `TagStatus` is `suggested`, `accepted` or `rejected`. Suggested tags are confirmed by a person. |
| `EvidenceVersion` | `version`, `uploadedAt`, `uploadedBy`, `note` | |
| `EvidenceInput` | `title`, `type`, `program`, `fileName`, `sizeKb`, `owner`, `expiresOn`, `note` | Payload for creating an evidence item. Allowed files: PDF, DOCX, XLSX, JPG, PNG, TIFF up to 20 MB. |

## Audits and actions (`features/audits/types.ts`)

The API's shapes (phase 8); see `docs/API_CONTRACT.md`.

| Entity | Key fields | Notes |
| --- | --- | --- |
| `QualityAudit` | `id`, `title`, `scope`, `kind`, `plannedOn`, `leadName`, `status: AuditStatus`, `findings`, `openFindings` | `AuditStatus` is `planned`, `inProgress` or `completed`. |
| `FindingSummary` | `id`, `code`, `severity`, `statement`, `status: FindingStatus`, `source`, `sourceLabel`, `actionsDone`, `actionsTotal`, `createdAt` | `FindingStatus` is `open`, `actionPlanned`, `verifying` or `closed`. |
| `FindingDetail` | the summary fields plus `source: FindingSourceInfo`, `rootCause`, `verificationNote`, `raisedBy`, `closedBy`, `closedAt`, `actions: CorrectiveAction[]`, `events: FindingEvent[]` | `FindingSourceInfo` carries, for KPI findings, `target`, `latest`, `onTarget` and `measuredSinceRaised`. |
| `CorrectiveAction` | `id`, `findingId`, `findingCode`, `title`, `ownerName`, `dueOn`, `status: ActionStatus`, `evidenceCode`, `completionNote`, `completedBy`, `completedAt`, `overdue` | `ActionStatus` is `todo`, `inProgress` or `done`. |
| `FindingEvent` | `kind`, `detail`, `actor`, `at` | One step of the closing-the-loop history. |
| `Risk` (`risks.ts`) | `id`, `code`, `title`, `description`, `category: RiskCategory`, `likelihood`, `impact`, `score`, `level: RiskLevel`, `ownerName`, `ownerId`, `mitigation`, `status: RiskStatus`, `reviewOn`, `reviewDue`, `findings: LinkedFinding[]`, `createdBy`, `createdAt`, `updatedAt` | Phase 11 (RSK-1). `RiskLevel` is `low`, `medium`, `high` or `critical` (`riskLevel(score)`, the same bands as the API). |

## Self-study (`features/accreditation/use-self-study.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `SelfStudySectionDetail` | `criterionId`, `content`, `citations`, `missingCitations`, `status: 'empty' \| 'draft' \| 'approved'`, `updatedBy`, `updatedAt`, `approvedBy`, `approvedAt` | `missingCitations` are cited codes with no evidence record. |
| `SelfStudySummary` | `criterionId`, `status`, `citations`, `updatedAt` | One per saved section of a framework. |

## Surveys (`features/surveys/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Survey` | `id`, `token`, `title: LocalizedText`, `audience`, `status: SurveyStatus`, `closesOn`, `questions: SurveyQuestion[]`, `responses`, `createdAt` | `LocalizedText` is `{en, ar?, ur?}`. `token` is the public link. Only `open` surveys before their close date accept responses. |
| `SurveyQuestion` | `id`, `type: QuestionType`, `prompt: LocalizedText`, `options: SurveyOption[]`, `required` | `QuestionType` is `rating`, `single` or `text`. |
| `PublicSurvey` | `token`, `title`, `status`, `closesOn`, `questions` | What a respondent receives: no id and no counts. |
| `SurveyResults` | `surveyId`, `responses`, `byLanguage`, `questions: QuestionResult[]` | `QuestionResult` is `{questionId, type, answered, mean, counts, texts}`. No respondent is identified. |

## KPIs (`features/kpis/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Kpi` | `id`, `code`, `name`, `category`, `unit`, `direction`, `target`, `frequency`, `ownerRole`, `values: KpiPoint[]`, `latest`, `onTarget`, `openFindings` | `direction` is `higher` or `lower` and sets whether a value is on target. `onTarget` is null until a value is recorded. |
| `KpiPoint` | `period`, `value`, `note`, `recordedBy`, `recordedAt` | |

## Governance (`features/governance/types.ts`)

Phase 10 (GOV-1): served by `/v1/governance/*`; the types match `api/app/schemas/governance.py`. States are computed by the API.

| Entity | Key fields | Notes |
| --- | --- | --- |
| `StrategicGoal` (`strategy.ts`) | `id`, `code`, `title`, `description`, `ownerName`, `ownerId`, `startsOn`, `endsOn`, `status: GoalStatus`, `kpis: GoalKpi[]`, `onTarget`, `measured`, `createdBy`, `createdAt`, `updatedAt` | Phase 11. `GoalKpi` is `id`, `code`, `name`, `unit`, `direction`, `target`, `latest`, `latestPeriod`, `onTarget` (null until measured), `retired`; `goalProgress()` gives the share on target. |
| `Committee` | `id`, `name`, `purpose`, `cadence`, `status`, `chairTitle`, `published`, `publishedBy`, `publishedAt`, `members: CommitteeMember[]`, `meetings`, `lastMeeting` | `cadence` is `monthly`, `quarterly` or `annual`; `status` is `active` or `dormant`. |
| `CommitteeMember` | `id`, `name`, `memberRole`, `hasAccount` | `memberRole` is `chair`, `secretary`, `member` or `observer`. |
| `Meeting` | `id`, `committeeId`, `committeeName`, `heldOn`, `attendees`, `minutes`, `minutesStatus`, `approvedBy`, `approvedAt`, `actions: MeetingAction[]` | `minutesStatus` is `draft` or `approved`; approved is final. |
| `MeetingAction` | `id`, `meetingId`, `committeeId`, `description`, `ownerName`, `mine`, `dueOn`, `status`, `overdue`, `doneBy`, `doneAt` | `mine`: the caller is the linked owner and may mark it done. |
| `Policy` | `id`, `code`, `title`, `ownerName`, `ownerId`, `category`, `published`, `reviewState`, `current`, `draft`, `versions: PolicyVersion[]` | `reviewState` is `draft`, `current`, `reviewDue` (within 60 days) or `overdue`. |
| `PolicyVersion` | `id`, `version`, `summary`, `evidenceCode`, `reviewDue`, `status`, `draftedBy`, `approvedBy`, `approvedAt` | `status` is `draft`, `approved` or `superseded`. |
| `Decision` | `id`, `code`, `committeeId`, `meetingId`, `meetingDate`, `decidedOn`, `summary`, `rationale`, `recordedBy` | |
| `TransparencySettings` | `enabled`, `contact`, `slug`, `updatedBy`, `updatedAt` | |
| `PublicTransparency` | university, published committees (chair title only), published policies, contact | From `GET /v1/public/transparency/{slug}`; no personal names. |

## Vendors (`features/vendors/types.ts`)

| Entity | Key fields | Notes |
| --- | --- | --- |
| `Vendor` | `id`, `name`, `service`, `ownerName`, `ownerId`, `risk: VendorRisk`, `dueDiligence: DueDiligenceStatus`, `dueDiligenceOn`, `dueDiligenceExpiresOn`, `contractEnd`, `contractState`, `nextReview`, `reviewOverdue`, `notes` | `VendorRisk` is `low`, `medium` or `high`. `DueDiligenceStatus` is `complete`, `pending` or `expired` (12 months after completion). `contractState` is `none`, `active`, `ending` (90 days) or `ended`. |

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
| `AdminUser` | `id`, `name`, `email`, `role: RoleId`, `program`, `status: AdminUserStatus`, `lastActive`, `accessExpiresOn`, `accessExpired`, `ssoLinked` | `AdminUserStatus` is `active`, `invited` or `suspended`. `accessExpiresOn` is the last day of access (phase 9). `ssoLinked` (phase 10) shows the Clear SSO link action. |
| `PilotStatus` | `dataMode`, `installationAllowsRealData`, `universityAccessExpiresOn`, `approval` | Phase 9, from `GET /v1/pilot`. |
| `AuditEntry` | `id`, `at`, `actor`, `action: AuditAction`, `target` | Append-only. `AuditAction` lists every audited write (123 types in `features/admin/types.ts`). |

## Relationships

- `Criterion.evidenceIds` → `EvidenceItem.id`
- `CriterionTag.criterionId` → `Criterion.id`
- `Committee.id` ← `Meeting.committeeId` and `Decision.committeeId`; `Meeting.id` ← `MeetingAction.meetingId` and `Decision.meetingId`
- `PolicyVersion.evidenceCode` → `EvidenceItem.id`
- `Survey.id` ← survey responses (server only)
- `FindingSummary.source` → a `QualityAudit`, `Kpi` or `Survey`; `CorrectiveAction.findingId` → `FindingSummary.id`; `CorrectiveAction.evidenceCode` → `EvidenceItem.id`
- `CourseOffering.clos` → `CloOutcome`; `CloOutcome.contributions` keys → `PloOutcome.code`
- `CourseFileSummary.id` = `CourseOffering.id`

## Persistence status

Signed in, users, the audit log, evidence, imported frameworks, AI verdicts and reviews, outcomes, course files, academics (curriculum, questions, rubrics, faculty profiles), the self-study, surveys, KPIs, audits, findings and actions plus, since phase 10, plans and invoices, governance (committees, minutes, policies, decisions, the public page) and vendors come from the database through the API. Every other module, and the whole app in demo mode, keeps mutable state in the client store (`lib/store/eqms-store.ts`), saved in `localStorage` under `eqms.store.v2` so edits survive reloads in that browser. Every store write goes through `updateAudited`, which appends an `AuditEntry`. The store starts empty. Settings, Privacy and data, Reset demo data clears it.
