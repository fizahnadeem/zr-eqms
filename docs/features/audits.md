# Audits and actions (closing the loop)

| | |
|---|---|
| Requirement IDs | AUD-1, RSK-1 |
| Phase | Frontend: 1, 8, 11 · Backend: 8, 11 |
| Status | Built (phase 8). Signed in, the screen reads and writes the database through the API. Signed out it shows an empty state. One sample audit is seeded on the server for the demo university. The risk register (RSK-1) was built in phase 11, slice 7 (migration 0019). |
| Owner roles | Read: everyone in the university. Plan audits, raise findings, record root causes and severity, plan and update actions: Edit right (QA Director, Dean, Programme Coordinator, Faculty). Verify and close, or reopen: Approve right (QA Director, Dean). Risks: everyone reads; add, change and link with the Edit right. |

## Purpose
Exit test of phase 8: "Closing-the-loop works end to end". A problem found by an audit, a KPI or a survey is fixed with evidence. The fix is verified, and every step stays visible.

## The cycle
1. **Raise** a finding from an audit (Audits tab), a KPI that missed its target (KPIs → Targets and trends), or survey results (Surveys → Results). It gets a code (F-001, F-002, …), a severity (major, minor, observation) and a statement.
2. **Root cause**: why it happened, recorded on the finding.
3. **Corrective actions**, each with an owner and a due date. Actions past their due date and not done are marked overdue. Since phase 11 the owner is picked from the university's accounts (`GET /v1/action-owners`); "Someone without an account" keeps a typed name. An owner with an account gets one email a day listing their actions that are due within 7 days or overdue, once per due date, unless they switched off "Actions due" in Settings (the `auditDue` preference) or their account is not active. Changing the owner or the due date reminds again.
4. **Done with evidence**: an action can be marked done only with the code of an evidence record that exists, such as EV-001 (`evidence_required`, `evidence_not_found`). The code links to the Evidence Library.
5. **Verify and close** (Approve right), with a verification note. The API refuses to close when:
   - not every action is done (`actions_open`)
   - the finding came from a KPI and no value recorded after the finding was raised meets the target (`effectiveness_not_shown`). The value that prompted the finding does not count.
6. **Reopen** a closed finding (Approve right), with a note.

The status follows from the facts and cannot be set by hand: **open** (no actions) → **action planned** → **awaiting verification** (all actions done) → **closed**.

**History**: every step is a row in `finding_events`, shown on the finding as "Closing-the-loop history", oldest first, with who and when. The steps are raised, root cause, severity, action planned, action updated (with evidence), KPI measured, closed and reopened. Each step is also in the audit log.

## Screens
- **Findings** tab: the list (code, source, statement, severity, status, actions done). The detail has the root cause, actions, the verification panel and the history. `/audits?finding=<id>` opens one finding.
- **Action board** tab: every action, grouped by to do, in progress and done, with overdue marked.
- **Audits** tab: planned audits (internal or external, date, lead, scope), with planned → in progress → completed, finding counts, **Raise a finding**, and a form to plan an audit.
- **Risks** tab (phase 11, RSK-1): the risk register. See below.
- **Dashboard**: open findings and overdue actions ([dashboard.md](dashboard.md)).

## Risk register (RSK-1, phase 11)
- A risk has a code (R-001, R-002, …), a title (not blank: a title of only spaces is refused with 422, QA bug #12), a description, a category (academic, compliance, operational, financial, reputational, strategic), a **likelihood** and an **impact** (each 1 to 5), an owner, a mitigation plan, a status (open, mitigating, accepted, closed) and an optional review date.
- **Score** = likelihood × impact (1 to 25). The **level** has fixed bands: low 1-4, medium 5-9, high 10-14, critical 15-25. The API computes both; the screen shows the same bands as a live preview while rating.
- **Owner**: an account from the same list as corrective actions (`GET /v1/action-owners`), or a typed name for someone without an account.
- **Heatmap**: a 5 × 5 grid of the risks that are not closed, likelihood up the side and impact along the bottom, each cell tinted by its level and showing its count. Every cell is a button with an accessible name ("Likelihood 4, impact 5: Critical, 1 risks") that filters the list to its risks; **Show all risks** clears it. A legend names the levels, so colour is never the only cue, and the list is the text alternative. In Arabic the grid mirrors, so impact grows to the left.
- **List**: closed risks last, then highest score, then code. Each card shows level and score, status, **Review due** when the review date has come and the risk is not closed, owner, mitigation and the **linked findings** (each opens the finding).
- **Linking findings**: an editor links any finding of the university to a risk, and unlinks it. Linking twice is harmless.
- Risks are university-wide: no programme scope (a risk usually spans programmes; the register is read by everyone and changed by editors).
- Not built: deleting a risk (a closed risk stays as the record), risk history beyond the audit log, AI suggestions.

## Frontend
- Route: `app/(app)/audits/page.tsx` → `features/audits/components/audits-view.tsx`
- Components: `risk-register.tsx`, `risk-heatmap.tsx`, `risk-form-dialog.tsx` (phase 11), `finding-list.tsx`, `finding-detail.tsx`, `root-cause-form.tsx`, `add-action-form.tsx`, `action-row.tsx`, `verify-panel.tsx`, `finding-timeline.tsx`, `action-board.tsx`, `audit-list.tsx`, `raise-finding-dialog.tsx` (also used from KPIs and surveys)
- Data: `features/audits/use-audits.ts`, `features/audits/use-risks.ts`
- Logic: `features/audits/utils.ts` (status tones, `nextAuditStatus`, `EVIDENCE_CODE`); `features/audits/risks.ts` (risk shapes, `riskLevel`, `heatmapCounts`)

## Backend
- Routes (`api/app/routers/quality.py`): `GET/POST /v1/audits`, `PATCH /v1/audits/{id}`, `GET/POST /v1/findings`, `GET/PATCH /v1/findings/{id}`, `POST /v1/findings/{id}/actions`, `POST /v1/findings/{id}/close`, `POST /v1/findings/{id}/reopen`, `GET /v1/actions`, `PATCH /v1/actions/{id}`. Full details in `docs/API_CONTRACT.md`.
- Service: `services/findings.py`
- Tables (migration 0008): `quality_audits`, `findings` (one source reference, checked by a constraint), `corrective_actions`, `finding_events` (ordered by an identity column). All have row-level security, and their foreign keys include the university.
- Risk register (phase 11, migration 0019): `api/app/routers/risks.py` (`GET/POST /v1/risks`, `PATCH /v1/risks/{id}`, `PUT/DELETE /v1/risks/{id}/findings/{findingId}`), `services/risks.py`, tables `risks` and `risk_findings`. Plan feature `quality` (`402` otherwise).
- Phase 11 (migration 0018): `corrective_actions.owner_id` and `reminded_for`. Reminders: `send_action_reminders` in `services/reminders.py`, run by `app.cli send-action-reminders` from `deploy/vm/scripts/reminders.sh` (counts only in logs).
- Audit actions: `auditPlanned`, `auditUpdated`, `findingRaised`, `findingUpdated`, `actionAdded`, `actionUpdated`, `actionCompleted`, `findingClosed`, `findingReopened`. Risks (phase 11): `riskAdded`, `riskUpdated` (likelihood, impact, status and category from and to; which text fields changed; the new score), `riskFindingLinked`, `riskFindingUnlinked`, with the risk code as target. They record codes, statuses and counts, never statements, titles or notes.
- Delete my data: the person's name on findings, actions and history steps is replaced by "Deleted user". Since phase 11 also on actions they own by account, on risks they own and on risks they added.

## Tests
- API: `api/tests/test_quality.py`:
  - the full loop from a KPI: refusals at each step, the exact order of history steps, the audit entries, isolation
  - audit and survey findings
  - deletion labels
- API: `api/tests/test_workflows.py` (phase 11): owner accounts (another university's or a suspended account refused), reminders once per due date and inside the window, reassigning, the "Actions due" opt-out
- API: `api/tests/test_risks.py` (phase 11): scoring and levels, codes, owners, the sort order, linking (twice is harmless, unknown finding 404), audit entries without titles, isolation between universities, Edit right, plan `402`; Delete my data labels
- Frontend unit: `frontend/tests/unit/quality.spec.ts` (audit status order, evidence code shape); `frontend/tests/unit/risks.spec.ts` (level bands over the whole grid, heatmap counts leave closed risks out, words in both languages)
- End to end: `frontend/tests/e2e/quality.spec.ts` (signed out: no tabs, so no risk register)
- **Exit test**, live stack: `frontend/scripts/stack-loop-check.mjs`. Through the screens it:
  - raises a finding from a missed KPI and records the root cause and an action
  - checks that done is refused without evidence and with an unknown code, then marks it done with an uploaded record
  - checks that closing is refused before the KPI meets its target, then closes after a new on-target value
  - checks the history and the audit log
  - checks that faculty cannot reopen
  - phase 11: adds a risk through the dialog (4 × 4 = 16, critical, owner by account), filters the heatmap to its cell and to another, links the loop's finding, sets it to mitigating, and checks the audit trail has no title
  - deletes everything it created

## Role scoping (phase 11)
An audit can name the programme it covers (**Programme** on the plan form; "Whole university" by default). Changes to that audit, its findings and their actions need the programme in scope (`404 not_found` otherwise); close and reopen also need the Approve right. University-wide audits and KPI or survey findings stay open to everyone with the right. Everyone still reads the whole quality loop. See [auth-and-roles.md](auth-and-roles.md).

## Known limits and next steps
- Risks cannot be deleted and have no review reminder email yet; the review date shows **Review due** on the card.
- Audit checklists and the audit calendar mock-ups were removed. Audits are a list with dates, and findings are raised from them directly.
- No AI root-cause suggestion yet. The root cause is written by a person.
- Reminders are daily emails only; there is no in-app reminder beyond the overdue mark and the notifications bell.
- Findings, actions and audits cannot be deleted in the app, by design: they are part of the quality record.
