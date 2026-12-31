# Governance and transparency

| | |
|---|---|
| Requirement IDs | GOV-1 |
| Phase | Frontend: 1 (screens), rebuilt in 10 · Backend: 10, slice 4 · Strategy: 11, slice 7 |
| Status | Built: committees and members, meetings with minutes and actions, the policy register, the decision log, the public page per university, and since phase 11 strategy (strategic goals measured by KPIs), configurable workflows and the report builder ([reports.md](reports.md)). Planned, not built: regulator-layout PDF and Word reports (below) |
| Plan | Comes with the quality feature (Pro, Enterprise): owner decision, phase 10 |

## What it includes
- **Committees**: name, purpose, how often it meets (monthly, quarterly, annual), active or dormant, and the chair's **title** (for example "Vice Rector for Quality", never a name). Members are linked to an account or typed by name, each with a role on the committee (chair, secretary, member, observer). A committee can be deleted only while it has no meetings or decisions; otherwise mark it dormant.
- **Meetings and minutes**: date, number of attendees and the minutes text (up to 20,000 characters).
  - Minutes are a **draft** until someone with the Approve right approves them.
  - **Approved minutes are final.** The API refuses any change to them, their actions' wording, owner or due date, and deleting the meeting. Corrections go in the next meeting's minutes. The operator can reopen minutes in the database if a real mistake must be undone, as with course files: `UPDATE meetings SET minutes_status = 'draft', approved_by = NULL, approved_by_label = NULL, approved_at = NULL WHERE id = '<id>';`
  - The minutes editor shows a notice, in English and Arabic: do not enter personal data beyond the names of those who attended (Known limits).
  - A draft meeting can be deleted; its decisions stay in the log without the link.
- **Meeting actions**: what, who (an account or a typed name) and when. Added and edited while the minutes are a draft. **Overdue** means not done and past its due date. The action's linked owner, or anyone with the Edit right, marks it done (or reopens it) at any time.
- **Policy register**: each policy has a code (`POL-001`), title, owner, category and versions.
  - A version carries a version number, a summary (up to 2,000 characters), an optional evidence code (`EV-012`) and a review date. The full text lives in the evidence library: the evidence code must exist, the same rule as for corrective actions.
  - One draft and one approved version at a time. Approving a draft makes it the version in force and marks the previous one **superseded**. A policy that was never approved can be deleted; the next policy takes the next free code.
  - **Review state**, computed by the API on every read: *not approved* (no version approved yet), *current*, *review due soon* (within 60 days of the review date) or *review overdue* (past it).
- **Decision log**: code (`D-001`), committee, optionally one of its meetings, date, the decision and its rationale.
- **Public page** (`/transparency/{slug}`), one per university, off by default:
  - Shows only approved and published policies (code, title, version in force, approval date), published committees (name, purpose, how often it meets, chair's title) and a contact email for questions about policies, committees and suppliers.
  - Names no person and claims no accreditation status or certification (rule 3.2.9).
  - **Nothing is public unless a person approved it**: an administrator switches the page on and sets the contact; an approver approves each policy version; an approver publishes each policy and committee.
  - An unknown slug, a suspended university, a plan without governance and a switched-off page all give the same 404 (`transparency_unavailable`), as with survey links. The page is server-rendered from `GET /v1/public/transparency/{slug}`, rate limited (60 per window per address; the address is not stored).
  - The old global `/transparency` page, which read sample frameworks, is gone: that address redirects to `/pricing`.
- **Dashboard**: overdue meeting actions show with the overdue corrective actions, labelled with their committee and linking to the minutes.
- **Notifications** (the bell): overdue meeting actions for everyone (External Reviewers only from approved minutes); policies whose review is due soon or overdue for the Edit right.

- **Strategy** (phase 11, slice 7; **Strategy** tab): strategic goals (G-01, G-02, …), each with a title, a description, an owner (an account or a typed name), an optional period (from, until; the end after the start) and a status: active, achieved or dropped. Each goal links the KPIs that measure it (the KPI module's own KPIs; linking twice is harmless; unlinking removes only the link). **Progress** is computed on every read: how many linked KPIs meet their target with their latest value, out of those that have a value ("1 of 2 measured KPIs on target", with a bar); a goal with no measured KPI says "Not measured yet". Retired KPIs stay linked and are marked. Active goals come first. Goals cannot be deleted: an achieved or dropped goal stays as the record (the app role has no `DELETE` on the table).
  Simplest design that covers GOV-1's strategy line: one level of goals measured directly by KPIs. Objectives, initiatives, a yearly review and plan approval are not built; the KPI module keeps the values and targets.
- **Workflows** (phase 11, slice 9; **Workflows** tab): configurable approval chains. A University Admin or QA Director (Administer right) defines a chain: a name, a record type (evidence, policy, risk, finding, course or other) and one to six steps, each decided by one role. Chains are switched off ("not in use"), never deleted. Anyone with the Edit right starts an active chain on one record by its code (EV-004, POL-001, R-002, F-003, a course code; checked to exist; "other" needs none) and says what is being approved; the run gets a code (WF-001). The steps are copied when it starts, so editing the chain later does not change it. The current step is decided by a person holding its role, **never by the person who started the run** (separation of duties): **Approve** moves to the next step or approves the run; **Return** (with a reason; the API refuses a blank one with 422, QA bug #10) ends it, and a new run is started after the changes. Chain names, step names and run titles are stripped and may not be blank. The starter or the Administer right cancels a running chain. The bell tells people whose role the current step waits for ("WF-001 … is waiting for your decision"). The list filters "Waiting for me", "Running" and "Finished"; each run shows its steps with who decided, notes and the current one marked. Decided steps stay (the app role has no `DELETE`). Workflows sit beside the fixed flows already built (curriculum steps, minutes and policy approval) and do not change them: a chain is a recorded sign-off on a record, not a lock on it.

## Who can do what
| Right (roles) | May |
|---|---|
| Everyone signed in | Read committees, meetings, actions, policies, decisions and the public page settings |
| Edit (QA Director, Dean, Programme Coordinator, Faculty) | Create and edit committees and members, record meetings and draft minutes, add and edit actions, add policies and draft versions, delete never-approved policies, record and edit decisions, add and edit strategic goals and link their KPIs |
| Approve (QA Director, Dean) | Approve minutes and policy versions, publish and unpublish committees and policies, delete committees |
| Administer (QA Director, University Admin) | Switch the public page on and off, set its contact email |
| An action's linked owner | Mark that action done or reopen it |
| External Reviewer | Read only, and only meetings whose minutes are approved |

## Rules kept from earlier phases
- Tenant tables with row-level security; children reference parents by (university, id) (migration 0013).
- **Audit log**: 27 actions for governance, vendors and the public page (`docs/DATA_MODEL.md`), plus 4 for strategy (`goalAdded`, `goalUpdated` with the status from/to and the changed fields, `goalKpiLinked`, `goalKpiUnlinked` with the KPI code; target the goal code) and 4 for workflows (`workflowTemplateSaved` with the record type, step count and in-use flag; `workflowStarted` with the record type and code; `workflowStepDecided` with the position, role, decision and resulting status; `workflowCancelled`; target the run code or template id), each with codes, ids, counts and changed field names only. Never minutes, summaries, rationale, goal titles, names or the contact address.
- **"Delete my data"**: the person's name becomes "Deleted user" on committee members, action and policy owners, strategic goal owners and every who-did-it field (published, created, approved, drafted, recorded, done by), and the link to their account is removed.
- **Plan gate in one place**: every governance route, the public page and the screens read `GOVERNANCE_FEATURE` only (`api/app/core/plans.py`, mirrored in `frontend/lib/constants.ts`). Setting it to `None` (`null`) would open governance to every plan, Basic included, without touching routes or screens.
- **Time windows in one place**: `api/app/core/windows.py` (60 days for policy review, mirrored in `frontend/lib/constants.ts` for the words on screen).

## Files
- API (strategy, phase 11): `api/app/routers/strategy.py`, `api/app/services/strategy.py`, `api/app/schemas/strategy.py`, `api/app/models/strategy.py`, `api/migrations/versions/0020_strategy.py`
- API (workflows, phase 11 slice 9): `api/app/routers/workflows.py`, `api/app/services/workflows.py`, `api/app/schemas/workflows.py`, `api/app/models/reports.py`, `api/migrations/versions/0021_reports_workflows.py`; the bell item in `api/app/services/notifications.py`
- API: `api/app/routers/governance.py`, `api/app/routers/public_transparency.py`, `api/app/services/governance.py`, `api/app/schemas/governance.py`, `api/app/models/governance.py`, `api/migrations/versions/0013_governance.py`, `api/app/core/windows.py`, `GOVERNANCE_FEATURE` in `api/app/core/plans.py`
- Demo sample (synthetic, placeholder names): `api/app/seed/sample-governance.json`, loaded by `seed-demo` once; the public page stays off
- Frontend: `features/governance/*` (`use-governance.ts`, `components/*`: committees, minutes, policy register, decision log, public page settings, owner picker; phase 11 `strategy-panel.tsx`, `goal-form-dialog.tsx`, with `strategy.ts` and `use-strategy.ts`; slice 9 `workflows-panel.tsx`, `workflow-dialogs.tsx`, with `workflows.ts` and `use-workflows.ts`), `features/transparency/components/public-transparency.tsx`, `app/(app)/governance/page.tsx`, `app/transparency/[slug]/page.tsx`, `app/transparency/page.tsx` (redirect), `features/dashboard/components/quality-cards.tsx`

## Tests
- `api/tests/test_governance.py`: committees and members (account links, another university's account refused), minutes final once approved, overdue actions on the list and in the bell, the owner marks done, External Reviewers see approved minutes only, policy versions and review states, evidence codes checked, decisions tied to the committee's meetings, the public page shows only what was published and the same 404 otherwise, a leak test (every private field carries a marker that must never reach the public answer; exact key sets for the page, its policies and committees; unpublished, unapproved and draft policies, a newer draft and a superseded version stay hidden; switched off or suspended gives byte for byte the unknown-slug answer), plan gate (402), "Delete my data", no minutes or contact address in the audit log
- `api/tests/test_approval_workflows.py` (phase 11 slice 9): chain templates (Administer right, unique names), runs on existing records only, the bell, step by step by role, never by the starter, returned and cancelled endings, deactivated chains, audit actions, isolation, plan gate, "Delete my data" labels
- `api/tests/test_strategy.py` (phase 11): codes, owners, the period rule, KPI links and progress from latest values (on target, below, not measured), status changes, ordering, an unchanged save not audited, Edit right, isolation, audit entries without titles, plan gate (402), "Delete my data" labels
- `api/tests/test_route_security.py`: the public route is listed with its reason; every other route needs a session and CSRF
- `frontend/tests/unit/governance.spec.ts`; `frontend/tests/unit/strategy.spec.ts` (progress share, words in both languages); `frontend/tests/unit/report-builder.spec.ts` (chain checks, record links); `frontend/scripts/stack-governance-check.mjs` step 6c (a chain decided through the bell, not decidable by its starter, cancelled; a saved report); e2e route, accessibility and mobile coverage; `routes.spec.ts` checks the `/transparency` redirect and the 404 for an unknown university
- `frontend/scripts/stack-governance-check.mjs`: the whole flow on the running stack, including the dashboard, the bell, the owner marking done, the public page on and off, and (phase 11) a goal owned by an account, measured by a sample KPI and achieved (a stale save refused with 409 `goal_changed`, a time without a zone 422), a course chain pinned to one offering (422 `course_offering_required` without `courseId` when the code names several) that Stack Faculty, outside the course, cannot decide (404), see as decidable or get in the bell

## Known limits
- **Names typed into minutes text are not removed by "Delete my data".** Only the structured name fields are. The minutes editor warns against entering personal data beyond attendee names; the question is listed for the lawyers in `docs/pilot/legal-questions.md`. Owner decision, phase 10: acceptable for now.
- Approved minutes cannot be corrected in the app (by design); the operator can reopen them in the database.
- Policy codes can be reused after a never-approved policy is deleted (the audit log keeps both events).
- No reminders by email for overdue actions or reviews; the dashboard and the bell show them.

## Planned, not built
- **Strategy, beyond goals** (built in phase 11 as goals measured by KPIs, above): objectives and initiatives under goals, a yearly review and plan approval are not built.
- **Workflows, beyond sign-off chains** (chains built in phase 11, slice 9, above): email reminders and deadlines per step, parallel steps, and chains that lock or change the record they approve are not built.
- **Regulator-layout reports**: generated documents (self-study, KPIs, attainment, findings, policies) as PDF or Word in each regulator's layout. The report builder (phase 11, [reports.md](reports.md)) covers ad hoc tables and CSV; formatted regulator reports wait until the owner has collected the regulators' official templates, and need a PDF or Word library (a new dependency, owner approval, rule 3.2.7).

## QA and security review fixes (phase 11, migration 0023)
- Strategy: `PUT /v1/governance/strategy/{id}` takes `updatedAt` (send back the string as read, unchanged; a time without a zone is `422`) and refuses a goal saved since with `409 goal_changed`; `ownerName: ""` without `ownerId` clears the owner.
- Workflows (AUTH-2): a run stores the record's `program_id` and `course_id` at start (evidence: its programme; a finding: its audit's programme, as for changing the finding; course: one offering the starter changes, picked by `courseId` when the code names several, else `422 course_offering_required`). Starting needs the record in the starter's scope; deciding needs it in the decider's (`404 not_found` otherwise), and `canDecide` and the bell item are hidden. Evidence follows the evidence rule (programmes the person sees); a finding needs its programme; a course needs the course (older runs fixed to a programme only need the programme). A course chain with no course fixed (from before migration 0023, or whose course was deleted) is in no scoped person's scope, so a QA Director decides it on the step's behalf (audited with `onBehalfOf`; never the starter, one step per person). Records without a programme stay open to the step's role.
- Tests: `api/tests/test_scoping.py` (workflow scope: evidence, findings, course offerings and unpinned chains), `api/tests/test_review_fixes.py` (stale goal, empty owner).
