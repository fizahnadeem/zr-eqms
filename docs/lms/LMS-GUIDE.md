# Building an LMS compatible with zircomium EQMS

A guide to what to build, in what order, and how it connects to the EQMS in this repository. Written after studying `1-requirements.md` to `6-memory.md`, `docs/DATA_MODEL.md`, `docs/API_CONTRACT.md` and the feature files in `docs/features/`.

Status: proposal. Nothing here is built. Owner decisions are listed in section 12.

---

## 1. What the EQMS already is, and why it matters for the LMS

| EQMS fact | Where | What it means for the LMS |
|---|---|---|
| Multi-tenant SaaS for universities (Pakistan, GCC). `university_id` on every tenant table, enforced by PostgreSQL row-level security | `2-architecture.md` 2.7, `docs/DATA_MODEL.md` | The LMS must be multi-tenant the same way, and must map its tenants 1:1 to EQMS universities |
| Programmes, PEOs, PLOs, course offerings (code + term), CLOs, CLO→PLO mapping with levels 1–3 | `docs/features/outcomes.md`, tables `programs`, `plos`, `courses`, `clos`, `clo_plo_links` | The LMS should **not** own outcomes. It reads courses and CLOs from the EQMS so every LMS assessment item can be tagged to a CLO |
| Marks are imported per course offering as CSV: `student_id,course_code,assessment,clo_code,mark_percent`; all or nothing; a new import replaces the course's marks | `docs/features/outcomes.md`, `POST /v1/courses/{id}/marks` | This is the **main data contract**. If the LMS gradebook can produce this CSV, the EQMS needs no change on day one |
| Student IDs are never stored. EQMS keeps `student_ref` = HMAC-SHA256 of `<university id>:<student id>`, key derived from a server secret | `docs/features/outcomes.md`, `6-memory.md` (Student IDs) | The LMS can't compute the ref (it doesn't have the key). It must send the plain student ID over a private channel and let the EQMS hash it, as the CSV import does today |
| Attainment rules R1–R9 (mean of a student's marks per CLO, pass threshold, target, weighted mapping, exact fractions) | `docs/evaluation/attainment-worked-example.md` | The LMS should send **raw marks per assessment per CLO**, not its own attainment figures. Only the EQMS calculates attainment |
| Course file checklist: `courseOutline`, `weeklyPlan`, `attendanceRecord`, `assessmentInstruments`, `answerKeys`, `studentWorkSamples`, `resultSheet`, `cloAttainment`, (optional) `studentFeedback`, `improvementPlan` | `api/app/services/course_files.py` | Most of these items **are created in an LMS**. The LMS can upload them as evidence and get them ticked automatically |
| Approving a course file locks its marks (`409 course_file_locked`) | `docs/features/course-files.md` | The LMS must stop syncing grades for that offering once the EQMS says it's locked |
| Question bank tied to a course CLO, with review then approval, hidden from External Reviewers. Rubrics with weights adding up to 100 and a CLO per criterion | `docs/features/academics.md` | Good source for LMS quizzes and rubric grading. Every question or rubric line then carries its CLO, so marks per CLO come out automatically |
| Early warnings are computed from marks only. *"Attendance and LMS activity will be added when the LMS provides them"* | `docs/features/academics.md`, `6-memory.md` (owner decision 2026-12-07) | Attendance and activity signals are the second thing the EQMS is waiting for from the LMS |
| Surveys (EN, AR, UR) with a public token link; audience includes `students` | `docs/features/surveys.md` | The LMS should show course-evaluation survey links to enrolled students. That feeds the `studentFeedback` checklist item |
| Evidence library: upload PDF/DOCX/scans, versions, expiry, AI tagging to criteria | `docs/features/evidence.md`, `POST /v1/evidence` | Where LMS artefacts (outlines, result sheets, attendance records) end up |
| Plans: Basic, Pro, Enterprise. Outcomes, course files and academics need Pro | `api/app/core/plans.py` | The LMS integration should sit in the `outcomes` feature (or its own `lms` feature). An LMS on a Basic tenant can't push marks (`402 plan_required`) |
| Roles: qaDirector, dean, programCoordinator, faculty, externalReviewer, universityAdmin. Rights: edit, approve, review, administer | `api/app/core/permissions.py`, `frontend/lib/permissions.ts` | The LMS needs these staff roles plus **student** (and maybe TA), which the EQMS has no account for |
| Sign-in: emailed single-use link, server-side sessions, CSRF on writes, OIDC SSO (Entra, Google) per university | `docs/features/auth-and-roles.md`, `docs/features/sso.md` | Reuse the same design. Staff can use the same university IdP for both products |
| One VM in Doha (e2-medium, 4 GB), Docker, Caddy, Postgres + pgvector, FastAPI api, Python worker, Next.js web. Shared `zr-platform` layout for "other zircomium agents" | `2-architecture.md`, `deploy/vm/platform/` | The LMS fits as another app on `zr-platform` with its own subdomain, containers and database. Architecture 2.10 says to **move to 8 GB first** |
| Rules: no real data before the legal gate, no personal data or document text in logs, every change audited, deletion within 7 days, backups at most 3 days, EN/AR + RTL, WCAG AA, 360 px | `3-rules.md`, `1-requirements.md` 1.5–1.6 | Apply all of them to the LMS. They're stricter here because the LMS holds **named students** |
| Out of scope: *"LMS and LMS integrations"* | `1-requirements.md` 1.7 | Must be changed before building (section 12) |

**The single most important difference:** the EQMS was designed to hold no student identities. An LMS can't work without them: names, emails, enrolments, submissions, grades. So the LMS is the system of record for students, and the EQMS stays pseudonymous. The integration boundary is where identities are hashed away.

---

## 2. Recommended shape

```
                 ┌──────────── university IdP (Entra / Google, optional) ────────────┐
                 │                                                                   │
        lms.<domain>  (students, faculty)                         eqms.<domain>  (QA staff)
   ┌──────────────────────────────┐                      ┌──────────────────────────────┐
   │ lms-web (Next.js)            │                      │ web (Next.js)                │
   │ lms-api (FastAPI)            │ ── private network ─▶│ api (FastAPI)                │
   │ lms-worker (Python)          │    integration API   │ worker                       │
   │ DB: lms (Postgres, RLS)      │ ◀── course/CLO pull ─│ DB: eqms (Postgres, RLS)     │
   └──────────────────────────────┘                      └──────────────────────────────┘
                    shared zr-platform: one Caddy, one Postgres server, separate databases and roles
```

- **A separate product and repository** (`zr-lms`), not a module inside this repo. Reasons:
  - different users (thousands of students vs a few dozen QA staff)
  - different data sensitivity (named students)
  - different load profile (submissions, file uploads, quiz traffic around deadlines)
  - the EQMS can keep its "no student identities" promise
- **Same stack and conventions** as the EQMS, so code, people and ops scripts carry over: Next.js 16 + Tailwind 4 + shadcn/ui, FastAPI + Pydantic + SQLAlchemy + Alembic, Postgres 17 with RLS, Postgres-table job queue with `SKIP LOCKED`, Docker Compose, Caddy, the same backup/monitor/release scripts.
- **Same tenant IDs.** A university exists in both systems with the same UUID (or a stored mapping). The Super Admin console creates the LMS tenant when it enables the LMS for a university.
- **Integration over a private channel only.** `lms-api` calls the EQMS `api` on the internal Docker network with a per-university integration credential. The EQMS api stays private (rule 3.2.5). No browser ever carries LMS data into the EQMS.
- **Alternative for universities that already have Moodle, Canvas or Blackboard:** build the *integration* first (section 7) as a connector that any LMS can feed (CSV, then LTI 1.3 / OneRoster). A full LMS of your own then becomes one more source. Decide this before writing LMS code (section 12, decision D1).

---

## 3. Scope: what the LMS must do

Priorities follow the EQMS convention: **L1** = minimum to be useful and compatible, **L2** = pilot, **L3** = later.

### 3.1 Users and roles

| Role | Main needs | Scope | P |
|---|---|---|---|
| Student | See courses, materials, submit work, take quizzes, see grades and feedback, answer course surveys | Own enrolments | L1 |
| Instructor (EQMS `faculty`) | Build course content, assessments with CLO tags, grade, record attendance, publish grades | Own course offerings | L1 |
| Teaching assistant | Grade and record attendance, no publishing | Assigned offerings | L2 |
| Programme Coordinator / Dean / QA Director | Read-only oversight, progress and completion, push to EQMS | Own programme / college / university | L1 |
| University Admin | Users, enrolments, terms, SSO, integration settings | Own university | L1 |
| zircomium Super Admin | Tenants, plans, enabling the integration | Platform | L1 |

Keep the EQMS role IDs for staff (`qaDirector`, `dean`, `programCoordinator`, `faculty`, `universityAdmin`) and add `student` and `teachingAssistant`. External Reviewers don't need LMS access. They see LMS output as evidence in the EQMS.

### 3.2 Functional requirements

| ID | Requirement | Accepted when | P |
|---|---|---|---|
| LMS-AUTH-1 | Invite-only sign-in by emailed link, server sessions, CSRF (same design as EQMS AUTH-1) | Link single use, expires | L1 |
| LMS-AUTH-2 | Roles, tenant isolation with RLS | No cross-university or cross-course access in tests | L1 |
| LMS-AUTH-3 | OIDC SSO per university (reuse `docs/features/sso.md` design) | Same IdP config works for EQMS and LMS staff | L2 |
| LMS-ORG-1 | Terms, programmes, course offerings, sections, enrolments | Imported from EQMS programme structure + CSV enrolment import | L1 |
| LMS-CNT-1 | Course pages: modules, weekly plan, files, links, announcements | Weekly plan exportable as the `weeklyPlan` checklist item | L1 |
| LMS-CNT-2 | Course outline (syllabus) with CLOs pulled from EQMS | Exported as `courseOutline` PDF | L1 |
| LMS-ASM-1 | Assignments with file submission, due dates, late rules | Every assignment has at least one CLO | L1 |
| LMS-ASM-2 | Quizzes (MCQ, short answer), time limits, attempts | Every question has a CLO; auto-marked per CLO | L2 |
| LMS-ASM-3 | Rubric grading, rubrics importable from EQMS academics | Rubric line → CLO; scores convert to marks per CLO | L2 |
| LMS-ASM-4 | Use approved EQMS question-bank items in quizzes | Only `approved` questions; text never logged | L3 |
| LMS-GRD-1 | Gradebook per offering: assessment × CLO × student, as percentages | Exports exactly the EQMS marks CSV | L1 |
| LMS-GRD-2 | Grade publishing to students, feedback, regrade requests | Audited | L1 |
| LMS-ATT-1 | Attendance per session (present, late, absent, excused) | Exported as `attendanceRecord`; feeds early warnings | L1 |
| LMS-ACT-1 | Activity signals: last access, submissions on time, missed deadlines | Aggregated weekly, no click logs sent to EQMS | L2 |
| LMS-INT-1 | Pull programme, courses, CLOs, pass threshold from EQMS | Codes match exactly; re-sync safe | L1 |
| LMS-INT-2 | Push marks per offering to EQMS | Same result as a hand-made CSV import of the same data | L1 |
| LMS-INT-3 | Push course-file artefacts as EQMS evidence and tick checklist items | Items ticked with "LMS" as the source | L2 |
| LMS-INT-4 | Push attendance and activity aggregates for early warnings | EQMS early warnings show the new flags | L2 |
| LMS-INT-5 | Show EQMS course-evaluation survey links to enrolled students | `studentFeedback` evidence appears | L2 |
| LMS-NOT-1 | Email and in-app notifications (deadlines, grades, announcements) | Bilingual templates, opt-out where allowed | L1 |
| LMS-PRV-1 | Delete a student's data (and a staff member's) | Gone everywhere, backups included, within 7 days | L1 |
| LMS-MOB-1 | Works on phones from 360 px; low-bandwidth friendly | Student flows pass at 360 px | L1 |
| LMS-LTI-1 | LTI 1.3 tool/platform support, OneRoster import | Can launch an external tool / be fed by an SIS | L3 |
| LMS-VID-1 | Video hosting | Out of scope at first: links to YouTube/Drive/Teams only | L3 |

### 3.3 Non-functional (inherited from EQMS 1.5, adjusted)

- English and Arabic with full RTL. Urdu for student-facing screens is worth considering early, since the student audience in Pakistan is wider than the QA audience.
- WCAG AA, 360 px and up, works on slow mobile connections (light pages, no heavy client bundles on student screens).
- Logs never contain submissions, grades, names, emails or student IDs.
- Every staff change, grade change and publish is audited.
- Backups at most 3 days. The deletion promise is 7 days.
- Capacity: plan for peaks (quiz start, deadline minute). Measure before a pilot. The current 4 GB VM won't host both products.

---

## 4. Data model (LMS database)

Every table except the platform catalogue carries `university_id` with an RLS policy on `current_setting('app.university_id')`. Children reference parents by composite (`university_id`, `id`) foreign keys, exactly as in EQMS (foreign keys bypass RLS, so the composite key is what stops a cross-tenant join).

| Table | Key columns | Notes |
|---|---|---|
| `universities` | `id` (same UUID as EQMS), `name`, `slug`, `status`, `eqms_linked` | Created by the Super Admin |
| `users` | `email` (unique, lowercase), `name`, `role`, `status`, `student_number` (students only), `sso_subject`, `locale` | `student_number` is the ID the EQMS hashes. Never sent to logs |
| `login_tokens`, `user_sessions` | as EQMS | Copy the EQMS design |
| `terms` | `code` (e.g. `2025-26 Fall`), `starts_on`, `ends_on` | Term codes **must equal** the EQMS `courses.term` strings |
| `programs` | `eqms_program_id`, `code`, `name`, `pass_threshold` | Read-only mirror of EQMS |
| `course_offerings` | `eqms_course_id`, `program_id`, `code`, `title`, `term`, `instructor_user_id`, `eqms_locked` | Mirror. (`code`, `term`) matches EQMS. `eqms_locked` is set when the EQMS course file is approved |
| `clos` | `eqms_clo_id`, `offering_id`, `code`, `statement` | Mirror. Read-only in the LMS |
| `sections` | `offering_id`, `name`, `staff` | Optional |
| `enrolments` | `offering_id`, `user_id`, `role` (`student`, `ta`, `instructor`), `status`, `enrolled_at`, `dropped_at` | |
| `modules`, `content_items` | `offering_id`, `position`, `title`, `kind` (`page`, `file`, `link`), `body`, `storage_key`, `visible_from` | Files on a volume with random keys, outside the web root |
| `announcements` | `offering_id`, `title`, `body`, `published_at` | |
| `assessments` | `offering_id`, `name` (unique per offering; this becomes the EQMS `assessment` column), `kind` (`assignment`, `quiz`, `exam`, `project`, `lab`), `max_points`, `due_at`, `published` | |
| `assessment_clos` | `assessment_id`, `clo_id`, `max_points` | How an assessment's points split across CLOs. Required: at least one row |
| `quiz_questions` | `assessment_id`, `clo_id`, `kind`, `body`, `options`, `answer`, `points`, `eqms_question_id` | Exam content: never logged |
| `rubrics`, `rubric_lines` | `assessment_id`, `name`, `weight`, `clo_id`, `levels` | Can be imported from EQMS rubrics |
| `submissions` | `assessment_id`, `student_id`, `attempt`, `submitted_at`, `late`, `storage_key`, `status` | |
| `scores` | `submission_id` or (`assessment_id`, `student_id`), `clo_id`, `points`, `graded_by`, `graded_at` | One row per student × assessment × CLO. The source of the marks CSV |
| `grade_publications` | `assessment_id`, `published_by`, `published_at` | |
| `attendance_sessions`, `attendance_marks` | `offering_id`, `held_on`, `status` per student | |
| `activity_daily` | `offering_id`, `student_id`, `day`, `views`, `submissions` | Aggregated, never raw clickstream |
| `eqms_sync_runs` | `offering_id`, `kind` (`structure`, `marks`, `attendance`, `activity`, `evidence`), `status`, `rows`, `error_code`, `started_at`, `finished_at`, `requested_by` | The integration history shown to staff |
| `jobs` | as EQMS | Postgres queue, `SKIP LOCKED` |
| `audit_log` | as EQMS | Append-only |
| `deletion_requests` | as EQMS | Counts only |

**Mark percent per CLO.** For each student, assessment and CLO: `mark_percent = 100 × points ÷ assessment_clos.max_points`, rounded to 2 decimals (the EQMS allows at most 2). A student with no score on a CLO gets **no row**, not 0. EQMS rule R1 treats a missing mark as "left out", and the early-warning "missed an assessment" flag depends on it. Decide with the QA expert whether a missed deadline is 0 or missing (section 12, decision D5).

---

## 5. The integration contract

Build it in two stages. Stage A needs **no EQMS code change**. Stage B adds a proper machine API to the EQMS.

### 5.1 Stage A: compatible files (no EQMS change)

| LMS output | Format | How it gets into EQMS |
|---|---|---|
| Programme structure | The EQMS programme JSON in reverse: the LMS **imports** `samples/outcomes/program.json`-style files, or an admin exports them from EQMS | Admin uploads to the LMS |
| Marks | `student_id,course_code,assessment,clo_code,mark_percent`, one file per course offering, ≤ 20,000 rows, ≤ 2 MB, unique (student, assessment, CLO) | Programme Coordinator downloads from LMS, imports in EQMS Outcomes → Marks import |
| Course outline, weekly plan, attendance record, result sheet | PDF (bilingual if the course is) | Uploaded to EQMS Evidence with the matching type (`syllabus`, `courseReport`, `dataset`) |

This proves the data is right before any network integration is built. The EQMS import already validates every row (`row:<line>:<reason>`). Make the LMS run the **same validation** before export, so faculty fix problems in the LMS, not in the EQMS.

### 5.2 Stage B: service-to-service API (new EQMS endpoints)

New router in the EQMS: `api/app/routers/integrations.py`, mounted at `/v1/integrations/lms`. Rules:

- **Reached only on the private Docker network** from `lms-api`, never through Caddy. Still checks the proxy secret, or a separate integration secret in the same middleware (rule 3.4).
- **Authenticated per university** with an integration credential created in the EQMS Super Admin console (or by the University Admin), stored hashed, shown once, rotatable. Each request carries it in `Authorization: Bearer …`. The request runs as a synthetic actor `integration:lms` with `app.university_id` set from the credential, never from the request body. RLS then works as for any user.
- **Plan-gated** by `Feature.OUTCOMES` (or a new `Feature.LMS`).
- **Audited** like human actions, with `actor_label` "LMS integration" and the requesting LMS user's name in `details` where there is one.
- **Idempotent.** Each push carries an `Idempotency-Key`. Re-sending the same marks gives the same result.
- **Same error format** `{ "error": "<code>", "fields": [...] }`.

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `GET` | `/v1/integrations/lms/programs` | Programmes with courses, terms, CLOs, pass threshold, instructor, and per course `courseFileLocked` | Same shapes as `/v1/programs/{id}`, without attainment |
| `GET` | `/v1/integrations/lms/programs/{id}/rubrics` | Rubrics with CLO per line | From `rubrics` |
| `GET` | `/v1/integrations/lms/courses/{id}/questions?status=approved` | Approved bank questions for a course | Text included. Never logged on either side |
| `PUT` | `/v1/integrations/lms/courses/{id}/marks` | Body: `{"rows":[{"studentId","assessment","cloCode","markPercent"}],"source":{"lmsOfferingId","exportedAt"}}` | Reuse `services/marks.py` **unchanged** for validation, hashing and replace-all. Audits `marksImported` with `source: "lms"`. `409 course_file_locked` stops the LMS |
| `PUT` | `/v1/integrations/lms/courses/{id}/attendance` | `{"rows":[{"studentId","sessions","present","late","absent","excused"}]}` | New table `attendance_summaries` (`course_id`, `student_ref`, counts). Hashed like marks |
| `PUT` | `/v1/integrations/lms/courses/{id}/activity` | `{"weekOf","rows":[{"studentId","lastActiveOn","onTime","late","missed"}]}` | New table `activity_summaries`. Weekly aggregates only |
| `POST` | `/v1/integrations/lms/courses/{id}/evidence` | multipart `file`, `itemKey` (one of the 10 checklist keys), `title`, `type` | Creates evidence through `services/evidence.py` (parsing, OCR, AI tagging as usual), then ticks the checklist item with `doneBy` = "LMS". Refuses `studentWorkSamples` unless anonymised (section 6) |
| `GET` | `/v1/integrations/lms/courses/{id}/surveys` | Open surveys with audience `students` for the course | Returns public `/respond/{token}` links |
| `GET` | `/v1/integrations/lms/status` | Plan, linked programmes, last pushes | For the LMS settings screen |

**EQMS changes that come with Stage B** (each needs an EQMS phase entry, a migration, a feature doc per rule 3.8, and tests):
1. Migration `0016_lms_integration`: `integration_credentials`, `attendance_summaries`, `activity_summaries` (tenant tables, RLS, composite FKs, deleted with the course).
2. `services/academics.py` early warnings gain flags such as **attendance below a threshold** (e.g. < 75%) and **inactive for N days / missed N deadlines**. Thresholds go in one constants file (like `core/windows.py`). The level is still computed, never stored.
3. Course file checklist items gain a `source` (`manual`, `lms`). A person can still untick them until approval.
4. Super Admin console: enable the LMS for a university, create or rotate credentials. The University Admin sees integration status in Administration.
5. `docs/features/lms-integration.md` from the template, rows in `docs/API_CONTRACT.md` and `docs/DATA_MODEL.md`, `1-requirements.md` 1.7 updated, `4-phases.md` new phase.
6. Tests: tenant isolation for the new routes (a credential for university A gets 404 on B's course), a locked course refuses, an LMS push equals the CSV import of the same data, no student ID in any table or log, deletion of a course removes summaries, plan gating `402`.

### 5.3 Direction of truth

| Data | Owner | Other side |
|---|---|---|
| Programmes, PLOs, CLOs, mapping, pass threshold, targets | EQMS | LMS mirrors, read-only |
| Curriculum version, rubric definitions, question bank | EQMS | LMS copies on demand |
| Students, enrolments, submissions, raw scores, attendance, activity | LMS | EQMS gets pseudonymous aggregates and marks only |
| Attainment, early warnings, course file approval | EQMS | LMS reads lock state only |
| Surveys and responses | EQMS | LMS only shows links |

Never compute attainment in the LMS and send it as a figure. Never let LMS course codes, CLO codes or term strings drift from EQMS ones: the LMS course must be **created from** the EQMS course offering, not typed again.

---

## 6. Privacy and security rules for the LMS

Everything in `3-rules.md` section 3.2 applies. On top of that:

1. **Named students are personal data of minors in some cases.** The legal gate in `docs/pilot/real-data-approval.md` must be extended to the LMS before any real student is invited. Use synthetic students (codes like `S01`) in the demo.
2. **What crosses to the EQMS:** student number (hashed there at once and never stored), assessment name, CLO code, percentages, counts. Never names, emails, submissions or free-text feedback.
3. **Student work samples** (`studentWorkSamples`) are documents with names on them. The LMS must strip the name and student number from the export (cover page generated by the LMS with `S-xxxxxxxx` codes), and the EQMS evidence pipeline's identifier stripping still runs. Prefer letting a person pick and anonymise samples rather than pushing automatically.
4. **Uploads are untrusted:** size and type limits, sniff bytes, store under random keys outside the web root, serve with `Content-Disposition: attachment` and a separate origin or a sandboxed CSP for any HTML.
5. **Quizzes:** server-side timing, answers never sent to the browser before submission, question text never logged, attempts rate-limited.
6. **Grades are audited** (who, before, after, why). Published grades change only with a reason.
7. **Delete my data / delete a student:** an `erase_user()`-style function that removes submissions, files, scores, attendance and activity, writes "Deleted user" over names in the audit log, and then tells the EQMS to re-sync affected courses (the EQMS only holds refs, so it may keep marks under the ref. Confirm this with the legal review, decision D7).
8. **Logs:** request path templates and IDs only, no bodies.
9. **Secrets:** integration credentials hashed at rest. SSO client secrets AES-GCM encrypted like EQMS (`core/encryption.py`).

---

## 7. Tech stack and repository layout

Mirror the EQMS so people and scripts carry over:

```
zr-lms/
  1-requirements.md 2-architecture.md 3-rules.md 4-phases.md 5-design.md 6-memory.md   # same pattern as EQMS
  frontend/            Next.js 16, React 19, Tailwind 4, shadcn/ui, zod; app/, components/, features/<name>/, lib/services, lib/i18n/{en,ar,ur}
  api/                 FastAPI, Pydantic, SQLAlchemy, Alembic; routers/, services/, models/, schemas/, adapters/eqms_client.py
  worker/              jobs/: send_email, eqms_push_marks, eqms_push_attendance, eqms_push_activity, eqms_push_evidence, render_pdf, autograde_quiz
  deploy/vm/           compose for the zr-platform layout (own subdomain, containers, database, roles lms_owner/lms_app/lms_auth/lms_worker)
  docs/                API_CONTRACT.md, DATA_MODEL.md, features/<name>.md
```

Copy rather than re-invent (from this repo):

| Reuse | From |
|---|---|
| Email-link sign-in, sessions, CSRF, rate limiter | `api/app/services/auth.py`, `core/security.py`, `core/ratelimit.py` |
| OIDC SSO, outbound guard | `services/oidc.py`, `services/sso.py`, `core/outbound.py` |
| Proxy secret middleware and same-origin proxy | `core/proxy_secret.py`, `frontend/app/api/v1/[...path]/route.ts` |
| Roles and rights pattern | `core/permissions.py`, `frontend/lib/permissions.ts` |
| Plans gating | `core/plans.py` |
| Audit log, error format | `services/audit.py`, `core/errors.py` |
| Encryption of secrets | `core/encryption.py` |
| Job queue | `worker/worker/queue.py` |
| Marks CSV validation (to run before export) | `api/app/services/marks.py` |
| App shell, design tokens, RTL, i18n, shared components | `frontend/components/layout/*`, `frontend/components/shared/*`, `5-design.md` |
| Backups, restore test, monitor, release and rollback | `deploy/vm/backup/*`, `deploy/vm/monitor/*`, `deploy/vm/scripts/*` |

Copy them as code, not as a shared library at first. Extract a shared `zr-core` package only once both products are stable.

Design: same tokens as `5-design.md`, so the two products feel like one family. Student screens need their own simpler navigation (Courses, To do, Grades, Calendar) instead of the QA sidebar.

---

## 8. Build phases

Same rhythm as the EQMS: one phase at a time, exit test before moving on, update `6-memory.md` after every session.

| # | Phase | Tasks | Exit test |
|---|---|---|---|
| L0 | Decisions and docs | Answer section 12. Update EQMS `1-requirements.md` 1.7 and add an LMS phase to `4-phases.md`. Write the LMS's own `1-…6-` files | Owner approves scope and integration design |
| L1 | Frontend core | Student and staff shells, course page, modules, assignment, gradebook, attendance screens on mock data, EN/AR/RTL, 360 px | All routes reviewed in both languages and themes |
| L2 | Backend foundation | FastAPI, Postgres with RLS, migrations, compose on zr-platform, sign-in, roles, audit log, tenant isolation tests | Isolation tests pass. Memory measured with both products running |
| L3 | Structure from EQMS (Stage A) | Import EQMS programme JSON → terms, offerings, CLOs. Enrolment CSV import | Codes and terms match EQMS exactly |
| L4 | Content and assignments | Modules, files, announcements, assignments with CLO split, submissions, grading, publishing, notifications | An instructor runs a full assignment cycle |
| L5 | Gradebook and marks export (Stage A) | Scores per CLO, `mark_percent`, the same validation as EQMS, CSV export per offering | **The exported CSV imports into EQMS with zero refused rows, and the attainment equals the hand-checked worked example** |
| L6 | Attendance and activity | Attendance sessions and marks, daily activity aggregates, attendance PDF export | `attendanceRecord` evidence uploads and parses in EQMS |
| L7 | EQMS integration API (Stage B) | EQMS migration 0016 and `/v1/integrations/lms/*`, credentials in the console, `lms-worker` push jobs, sync history screen, lock handling | Push equals CSV import. Locked course refuses. Isolation tests on both sides |
| L8 | Early warnings and course files | EQMS early warnings with attendance and activity flags. LMS pushes outline, weekly plan, attendance record and result sheet and ticks checklist items. Survey links in the LMS | A course file reaches "all required items done" mostly from the LMS. Early warnings show the new flags on the sample |
| L9 | Quizzes and rubrics | Quiz engine with CLO per question, autograde, rubric grading, import of EQMS rubrics and approved questions | Quiz and rubric scores flow to EQMS per CLO |
| L10 | Pilot readiness | Delete my data, backups and restore test, security review, legal gate extended to students, load test at deadline peak | Written approval for real student data |
| L11 | Later | SSO shared with EQMS, LTI 1.3, OneRoster/SIS import, Urdu student UI, mobile PWA offline reading | As needed |

**Demo scope:** L0 to L5 is the smallest thing that proves compatibility: a synthetic course in the LMS produces marks that the EQMS turns into the same attainment as the worked example.

---

## 9. Testing (what must exist before merge)

Following `3-rules.md` 3.6:

- **Tenant isolation:** every LMS route, and every new EQMS integration route, with two universities.
- **Course isolation:** a student can't read another course's content, another student's submission or grades. An instructor can't grade a course they don't teach.
- **Marks contract tests:** golden files. A synthetic gradebook → exported CSV byte-for-byte equal to `samples/outcomes/marks-cs101.csv`-style fixtures. Push via API → EQMS attainment equals `docs/evaluation/attainment-worked-example.md`.
- **Validation parity:** the LMS pre-export validation refuses the same rows with the same reasons as `services/marks.py` (share the test cases).
- **No identities across the boundary:** a test that scans EQMS tables and logs after a push for names, emails and student numbers.
- **Lock:** an approved course file makes the push answer `409`, and the LMS shows it.
- **Deletion:** a student's data gone from LMS tables, files and (after 3 days) backups.
- **Quiz security:** answers not in any response before submission. Time limit enforced server-side.
- **Playwright:** student and instructor flows at 1440 px and 360 px, EN/light and AR/dark, axe WCAG AA.

---

## 10. Infrastructure notes

- The current VM is 4 GB and the EQMS alone uses most of it (`2-architecture.md` 2.3). Architecture 2.10 already says to move to 8 GB before a second product. Do it before L2's memory measurement.
- Disk: 40 GB is too small for student submissions at pilot scale. Plan a separate volume or object storage (needs owner approval: rule 3.2.7, no new cloud services without approval).
- Submission peaks: the job queue handles emails and pushes, not request-time work. Rate-limit uploads per user.
- Backups: the same encrypted `pg_dump` + files scheme, 3 days. Submissions make backups large, so measure the restore time against the 4-hour target.
- Subdomain: e.g. `lms.demo.zircomium.com`, routed by the shared Caddy (`deploy/vm/platform/`), with its own security headers and an upload size limit.

---

## 11. How to start (first week)

1. Read in this repo: `1-requirements.md`, `3-rules.md`, `docs/features/outcomes.md`, `docs/evaluation/attainment-worked-example.md`, `docs/features/course-files.md`, `docs/features/academics.md`, `docs/features/auth-and-roles.md`, `docs/features/plans.md`.
2. Get the owner's answers to section 12.
3. Create the `zr-lms` repo with the six numbered docs, copying the EQMS structure, and section 3 of this guide as its `1-requirements.md`.
4. Write the marks contract test first (L5 exit test) against the EQMS sample files, so everything after it is built to pass a fixed target.
5. Build L1 (screens on mock data), then L2.

---

## 12. Decisions the owner must make before building

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Build our own LMS, or integrate existing LMSs (Moodle, Canvas, Blackboard) into the EQMS? | (a) own LMS, (b) connector only, (c) connector first, own LMS later | (c). Many target universities already run Moodle. The Stage A CSV and Stage B API serve both, so the work isn't lost |
| D2 | Separate product or EQMS module? | separate repo and DB / module in this repo | Separate (section 2): keeps the EQMS free of student identities |
| D3 | Change EQMS `1-requirements.md` 1.7 (LMS out of scope) | — | Yes. Add requirement `LMS-INT` (integration) to the EQMS and a new phase |
| D4 | Plan placement | integration in `outcomes` (Pro+) / new `lms` feature / LMS sold separately | New `Feature.LMS` in `core/plans.py`, so it can be priced on its own |
| D5 | Missed assessment: 0 or missing? | 0 / no row | No row (matches EQMS R1 and the "missed an assessment" flag). The QA expert confirms |
| D6 | Assessment weights | EQMS uses equal weights per mark (`6-memory.md`, Attainment) | Keep equal weights in EQMS. If weights are needed, that's an EQMS change to agree with the QA expert, not something the LMS works around |
| D7 | After a student is deleted in the LMS, may the EQMS keep marks under the pseudonymous ref? | keep / delete | Ask in the legal review (add to `docs/pilot/legal-questions.md`) |
| D8 | Early-warning thresholds | attendance %, inactive days, missed deadlines | 75% attendance, 14 days inactive, 2 missed deadlines, in one constants file |
| D9 | Hosting size and file storage | 8 GB VM; disk volume vs object storage | 8 GB VM before L2. Storage decision before L4 |
| D10 | Student languages | EN, AR / plus UR | EN and AR at L1, UR at L11 unless a Pakistani pilot needs it sooner |
| D11 | Who links a university to the LMS | Super Admin only / University Admin too | Super Admin creates the link, University Admin rotates credentials (like SSO) |
