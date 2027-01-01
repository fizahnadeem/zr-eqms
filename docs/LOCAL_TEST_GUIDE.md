# Local test guide

Test the whole product on one Windows machine before any VM deploy. Everything here is synthetic (rule 3.2.1). Nothing leaves the machine: email goes to an outbox file, and the AI is the offline demo provider unless you switch on Gemini (section 9).

## 1. Start, stop, reset

You need Docker Desktop, running ("Engine running"), and about 6 GB of free disk. Open PowerShell in the repository folder (`eqms`).

| Task | Command |
|---|---|
| First start: creates `deploy\vm\.env` with random secrets if missing, builds the three images, starts the stack, seeds every role, opens the browser | `.\deploy\local\eqms.ps1 start` |
| After pulling new code | `.\deploy\local\eqms.ps1 start -Build` |
| Open the app | `.\deploy\local\eqms.ps1 open` (https://eqms.localhost:8443) |
| List the accounts | `.\deploy\local\eqms.ps1 accounts` |
| Read the emails the app sent | `.\deploy\local\eqms.ps1 outbox` |
| Open a sign-in link from the outbox | `.\deploy\local\eqms.ps1 link -To qa@demo.example.edu -Open` |
| Health of each container | `.\deploy\local\eqms.ps1 status` |
| Recent log lines | `.\deploy\local\eqms.ps1 logs -Service api` (or `web`, `worker`, `db`, `caddy`) |
| Stop, keeping the data | `.\deploy\local\eqms.ps1 stop` (start again with `start`) |
| Erase everything and start fresh | `.\deploy\local\eqms.ps1 reset` (asks you to type RESET) |

If PowerShell refuses to run scripts, allow it for this window only: `Set-ExecutionPolicy -Scope Process Bypass`.

The browser warns once about the certificate: Caddy issues its own for `eqms.localhost`. Continue to the site. Chrome and Edge resolve `*.localhost` to this machine without any hosts-file change.

`reset` removes the database, uploaded files and the outbox. Use it before a clean run of the scripts below, so codes such as EV-001, F-001 and R-001 match.

## 2. Accounts

`start` and `seed` create one account per role in each of the five demo universities. The address is `<role>@<university>.example.edu`.

| Account | Role | Scope |
|---|---|---|
| `admin@…` | University Admin | whole university; administration only, no edits to quality records |
| `qa@…` | QA Director | whole university; edits, approves, reviews AI verdicts, administers |
| `qa2@…`, `qa3@…` | QA Director | as `qa@…`: second and third approvers, because a curriculum version needs three approvers who are not its author, one step each |
| `dean@…` | Dean | programmes of the College of Computing (the BSCS sample programme) |
| `coordinator@…` | Programme Coordinator | the BSCS programme |
| `faculty@…` | Faculty | the course CS101, which they teach |
| `reviewer@…` | External Reviewer | read-only, access ends after the default reviewer period |

| University | Slug | Plan | Use it to test |
|---|---|---|---|
| Al Noor University (sample), Pakistan | `demo` | Enterprise | every module, with the full sample (KPIs, survey, audit, curriculum, governance) |
| Britt's University (sample), UK | `demo-uk` | Pro | a second tenant on Pro: nothing from Al Noor is visible |
| Lakeside State University (sample), US | `demo-us` | Pro | as above |
| Al Waha University (sample), UAE | `demo-uae` | Basic | plan limits: no AI, outcomes or quality modules |
| Al Rawdah University (sample), Saudi Arabia | `demo-ksa` | Basic | as above |

**Signing in.** The sign-in page shows a quick sign-in list with one button per account (`DEV_SIGN_IN=true`, local only). To test the real emailed link instead, type the address, press **Email me a sign-in link**, then run `.\deploy\local\eqms.ps1 link -To <address> -Open`. A link works once, for 15 minutes; an address may ask for 5 links per 15 minutes (restart the API with `docker compose restart api` in `deploy\vm` to clear the counter). Only invited addresses get a link: any other address sees the same "Check your email" message but nothing is sent, so nobody can find out who has an account.

**Real emails from this PC (optional).** With the Spacemail settings in `deploy\vm\.env`, check them first; this connects, starts TLS and logs in, and sends nothing: `docker compose exec -e NOTIFIER=smtp api python -m app.cli mail-test --check` (in `deploy\vm`). To have the app email every link for real, set `NOTIFIER=smtp` and `DEV_SIGN_IN=false` in `.env`, then `docker compose up -d --no-build api`. The quick sign-in list and the `outbox` and `link` commands stop working until you set them back. Links point at `https://eqms.localhost:8443`, so they open only on this PC.

**Super Admin (the zircomium console).**
1. `.\deploy\local\eqms.ps1 superadmin` creates `superadmin@zircomium.localhost` and prints its authenticator key **once**. Add it to an authenticator app, or keep the key in that window only.
2. Open https://eqms.localhost:8443/platform/sign-in, enter the address, ask for a link, then `.\deploy\local\eqms.ps1 link -To superadmin@zircomium.localhost -Open`.
3. Enter the 6-digit code from the app, or from `.\deploy\local\eqms.ps1 code` (paste the key; it is neither shown nor stored).
4. Running `superadmin` again issues a new key and the old one stops working.

## 3. Sample files

| File | Use |
|---|---|
| `samples\evidence\en-policy.pdf` | English policy with a sample email, phone and CNIC that must be stripped from the extracted text |
| `samples\evidence\ar-minutes.pdf` | Arabic meeting minutes (text layer) |
| `samples\evidence\en-scan.png` | English scan (OCR) |
| `samples\evidence\ar-scan.pdf` | Arabic scan inside a PDF (OCR) |
| `samples\evidence\mixed-syllabus.docx` | English and Arabic syllabus (Word) |
| `samples\evidence\kpi-dataset.xlsx` | English and Arabic spreadsheet |
| `samples\outcomes\program.json` | the BSCS programme (already imported in every demo university) |
| `samples\outcomes\marks-cs101.csv`, `marks-cs201.csv` | marks for CS101 and CS201; the expected attainment figures are in `docs\evaluation\attainment-worked-example.md` |

The survey link of Al Noor's open sample survey is printed by `start` and `seed` (`https://eqms.localhost:8443/respond/<token>`). Open it in a private window: it needs no account.

## 4. How to run the scripts

- Each script below is numbered. Run it as the role named, first in **English**, then again in **Arabic**: switch with the language button in the header (العربية / English). In Arabic, check that the layout mirrors (menu on the right, text right-aligned), that numbers, codes and dates read correctly, and that no English is left on the screen apart from data you typed.
- Do one pass in **dark mode** (the sun/moon button) and one at **phone width** (DevTools, 360 px, or a real phone on the same network is not possible: `eqms.localhost` is this machine only).
- Every screen has a loading state, an empty state and an error state. To see the error state, stop the API (`docker compose stop api` in `deploy\vm`), reload, check the message and the **Try again** button, then `docker compose start api`.
- "Refused" below means the button is absent or disabled, and the API answers `403` (missing right) or `404` (outside your scope) if called directly.
- Write down anything that differs, with the role, language, screen and time. The audit log (script 13) shows what the app recorded.

## 5. Test scripts

### 1. Sign-in and session (everyone)
1. Sign in with the quick sign-in button as `qa@demo.example.edu`. You land on the dashboard; the header shows your name and university.
2. Sign out (account menu). Open https://eqms.localhost:8443/dashboard: you are sent to the sign-in page.
3. Sign in with the emailed link (section 2). Use the same link again: it is refused.
4. Open two tabs. In tab B sign in as `faculty@demo.example.edu`. Return to tab A: it reloads as the faculty member.
5. As `admin@demo.example.edu`: **Administration → Users** shows when the External Reviewer's access ends; change the date.

### 2. Dashboard (every role, Enterprise and Basic)
1. As `qa@demo`: readiness per framework, deadlines, my KPIs, open findings and overdue actions, attainment trend and programme comparison.
2. **Insights** card: each line names its records (codes) and opens the right screen. Click **Write an AI digest**: a short AI suggestion appears, marked as such, written only from those lines (demo provider locally). Switch to Arabic and write it again.
3. As `faculty@demo`: only cards for what Faculty can see; attainment only for CS101.
4. As `qa@demo-ksa` (Basic): cards for modules outside the plan are not shown or say the plan does not include them.

### 3. Evidence library (QA Director, Dean, Faculty, External Reviewer)
1. As `qa@demo`: **Upload** `en-policy.pdf`. It gets a code (EV-…), status processing, then ready, with suggested tags. Open it: the extracted text has no email, phone or CNIC.
2. Upload `ar-minutes.pdf`, `ar-scan.pdf` and `en-scan.png`. Each is marked Arabic or English; scans are marked OCR.
3. Accept one suggested tag and reject another. Upload a new version of a record: the version list grows.
4. Set an expiry date in the past on one record (edit): it shows as expired.
5. Try to upload a `.exe` renamed to `.pdf`: refused.
6. As `coordinator@demo`: upload with programme BSCS. As `faculty@demo`: you can see it; you cannot change records of other programmes.
7. As `reviewer@demo`: read-only; no upload button.
8. As `qa@demo-uk`: none of Al Noor's records are visible.

### 4. Accreditation: frameworks, review, self-study, mock review
1. As `qa@demo`: **Accreditation** lists the frameworks switched on for Al Noor (HEC, ABET, AACSB). Open one: readiness, criteria count.
2. **Evaluate all criteria with AI** (demo provider): the page refreshes until every criterion has a verdict.
3. Open a criterion: the verdict sits in a dashed "AI suggestion" frame with the quote highlighted in the source. Accept it. Then change another one with a note; reject a third with a note. Each appears in Decision history.
4. **Self-study** tab: pick a criterion, write a narrative citing an evidence code (EV-001) and a code that does not exist (EV-999999). Save draft: the missing code is marked "not found" and **Approve section** is refused. Remove it, save, approve.
5. **Mock review** tab: **Run mock review**. Each criterion with a weakness lists the reviewer's questions (no evidence, no section, not decided, expired evidence…). The criterion you approved in step 4 has no question about its section. "Ready for submission" only when there is no major finding.
6. As `coordinator@demo`: can evaluate and review; cannot approve a section. As `faculty@demo`: can write a draft; no evaluate button. As `reviewer@demo`: everything read-only, mock review can be run.
7. As `qa@demo-ksa` (Basic): no AI evaluation button; a note says AI is not in the plan.

### 5. Regulator page (everyone)
1. As `qa@demo`: Al Noor's regulators (HEC primary, ABET and AACSB extra) with their rule documents.
2. As `qa@demo-ksa`: only NCAAA (Basic has no extra regulators).

### 6. Outcomes (OBE) and marks (QA Director, Coordinator, Faculty)
1. As `qa@demo`: **Outcomes** shows BSCS with PEOs, PLOs, CLOs and the CLO-to-PLO mapping.
2. As `faculty@demo`: in CS101, **Import marks** with `marks-cs101.csv`. The attainment figures match `docs\evaluation\attainment-worked-example.md`.
3. As `faculty@demo`: CS201 is not offered (you do not teach it). As `coordinator@demo`: import `marks-cs201.csv`.
4. Edit a CLO target (Coordinator). Edit a PLO statement. **Terms** tab: give 2025-26 Fall and Spring dates; trends then order by date.
5. As `dean@demo-uk`: BSCS of Britt's University only; nothing from Al Noor.

### 7. Course files (Faculty, Coordinator, Dean)
1. As `faculty@demo`: open CS101's course file, tick checklist items, attach evidence to an item, draft the narrative (an AI suggestion appears in the dashed frame; nothing is saved until you accept it).
2. As `dean@demo`: approve the file. It locks: marks and CLO targets of CS101 cannot change. Print it: the print page has the zircomium mark.
3. As `dean@demo`: reopen it with a note; the note shows on the file and the report needs a new approval.
4. As `faculty@demo`: approve is refused.

### 8. Academics (QA Director, Coordinator)
1. As `qa@demo`: curriculum versions, question bank, rubric and early warnings for BSCS.
   To approve a curriculum version: draft and submit it as `qa@demo`, then approve one step each as `qa2@demo`, `qa3@demo` and `dean@demo` (the author can never approve, and one person approves one step only; "That did not work" otherwise).
2. As `coordinator@demo`: add a question; as `faculty@demo`: read-only outside CS101.
3. Attendance and Moodle signals: as `qa@demo`, **Outcomes → Moodle**, choose CS101 and import an attendance CSV (`student_id,sessions,attended`, for example `S01,20,10`). A row with more attended than sessions refuses the whole file with the row number. Back in **Academics → Early warnings**, S01 shows "Attendance below 75% in a course" and its attendance per course.

### 9. Surveys (QA Director, Coordinator; anyone with the link)
1. As `qa@demo`: the sample course experience survey is open. Copy its link (or use the one `seed` printed).
2. In a private window, answer it in Arabic and in Urdu on a 360 px window. No sign-in, no name asked.
3. Back as `qa@demo`: results show the responses and the mean. Close the survey; the link then says it is closed.
4. Create a new survey in English and Arabic, open it, and raise a finding from its results.

### 10. KPIs (QA Director, Coordinator)
1. As `qa@demo`: **KPIs** lists six sample KPIs. Record a value below target for one; the trend shows it.
2. Raise a finding from the missed KPI (button beside it).
3. Edit a KPI's target; retire it (values refused) and restore it, with **Show retired KPIs**.
4. As `reviewer@demo`: read-only.

### 11. Audits, findings, actions and risks (QA Director, Dean, Coordinator, Faculty)
1. As `qa@demo`: **Audits & Actions** → Audits: plan an audit for programme BSCS. Raise a finding from it.
2. On the finding: record a root cause, add a corrective action owned by `Sample Faculty, Al Noor University` due next week.
3. As `faculty@demo`: mark the action done without evidence (refused), with EV-999999 (refused), then with a real code (EV-001).
4. As `qa@demo`: close the finding with a note. For a KPI finding, closing is refused until a new on-target value is recorded. Reopen it with a note.
5. **Action board**: actions grouped by status, overdue marked.
6. **Risks** tab: **Add risk**: likelihood 4, impact 5 shows "Score 20: Critical" before saving. Owner from the list, or "Someone without an account". Save: code R-001.
7. On the heatmap, select the cell at likelihood 4, impact 5: the list shows only that risk. **Show all risks**.
8. Link the finding from step 1 to the risk; open it from the risk card; unlink it. Edit the risk to Mitigating, then Closed: it leaves the heatmap and moves to the end of the list.
9. As `faculty@demo`: can add and change risks; cannot change the BSCS audit's finding (outside Faculty scope: university-wide audits only). As `reviewer@demo`: read-only, no **Add risk**.
10. As `qa@demo-ksa` (Basic): the page says the plan does not include quality modules.
11. Run `.\deploy\local\eqms.ps1 outbox`: the action owner got a reminder only if `send-action-reminders` ran (`docker compose run --rm --no-deps api python -m app.cli send-action-reminders` from `deploy\vm`).

### 12. Governance and vendors (QA Director, Dean)
1. As `qa@demo`: committees, meetings with actions, the policy register (draft and approve a version), the decision log.
2. **Vendors**: add a vendor with a risk level, due diligence and a contract end date within 90 days: it shows as ending soon.
3. **Strategy** tab: **Add goal** owned by `Sample Dean, Al Noor University`, from this year to the next. It says "Not measured yet". Link two sample KPIs, one meeting its target and one not: progress reads "1 of 2 measured KPIs on target". Unlink one; set the goal to Achieved: it moves after the active goals. As `reviewer@demo`: read-only.
4. **Workflows** tab, as `admin@demo`: **Add approval chain** "Evidence sign-off", record type Evidence, steps "Course lead" (Faculty) then "QA sign-off" (QA Director). As `qa@demo`: **Start a workflow** on an evidence code (e.g. EV-001). As `faculty@demo`: the bell says it is waiting; **Approve step**. As `qa@demo`: you cannot decide the second step of a chain you started; **Cancel workflow**. Start another and, as `faculty@demo`, **Return** it with a reason: it ends as Returned.
5. **Reports** (sidebar), as `qa@demo`: choose Risks, columns Code, Score, Level, filter Score at least 10, count by Level, sort by Score descending; **Run report**, **Export CSV**, **Save report**. As `coordinator@demo`: the saved report is listed and runs; evidence follows the coordinator's programmes. As `faculty@demo`: reports are for reviewers. As `qa@demo-ksa` (Basic): only Evidence and Accreditation criteria can be chosen.
6. As `admin@demo`: in **Governance**, switch on the public transparency page with a contact address (Administer right), then open https://eqms.localhost:8443/transparency/demo in a private window.

### 13. Administration (University Admin, QA Director)
1. As `admin@demo`: **Users → Invite user** with a new address and role Dean. Run `outbox`: the invitation is there. Set the Dean's college (**Colleges** tab and the user's scope).
2. Change a role, suspend a user (they cannot sign in), reactivate.
3. Set the Coordinator's programmes; check, as that Coordinator, that the programme list follows.
4. Audit log: filter by action and person; page through; **Export these entries** (CSV).
5. **Exports**: export each dataset as CSV; open one in Excel: values starting with `=` are quoted, not formulas.
6. Single sign-on tab (Enterprise): shows how to connect an identity provider. A real provider cannot be tested locally (section 8).
7. As `admin@demo-ksa`: the plan panel shows Basic and its user limit (25).
8. As `dean@demo`: Administration is not offered.
9. **Pilot readiness** tab: the real-data gate is closed (synthetic data only).
10. **Moodle** tab (Pro and Enterprise): shows the set-up steps; an `http://` address is refused; any https address you type fails the check because no real Moodle is reachable from here (section 8), and nothing is saved.

### 14. Settings and privacy (everyone)
1. Switch language and theme; reload: both are kept.
2. Notification preferences: switch off "Actions due"; the reminder in 11.11 then skips you.
3. **Download my data**: a file with your own records only.
4. As a fresh invited user (13.1): **Delete my data**, confirm. You are signed out; `outbox` shows the confirmation; your name on findings, actions and risks now reads "Deleted user".
5. The last administrator cannot delete themselves.

### 15. AI assistant (QA Director, Coordinator, Faculty; Pro and Enterprise)
1. As `qa@demo`: open **AI Assistant** in the header, ask in English "What does our policy say about plagiarism?" and in Arabic. Answers quote your evidence, with codes; a question about something not in the evidence says so.
2. As `faculty@demo`: answers come only from evidence Faculty can see.
3. Ask many questions quickly: after the per-person limit, the assistant asks you to wait.

### 16. Notifications bell (everyone)
1. After 11.2 and 13.1, the bell shows new items; open one; mark all read.

### 17. Plans, pricing and invoices (QA Director, University Admin, Super Admin)
1. As `qa@demo`: **Administration** shows the plan (Enterprise), its limits and any invoices. Open the public pricing page (`/pricing`).
2. As Super Admin (section 2): **Universities** → Britt's University → change the plan to Basic. As `qa@demo-uk`, reload: quality modules are gated. Change it back to Pro.
3. As Super Admin: write an invoice for Al Noor and send it. As `qa@demo`: it appears in Administration; print it (the browser saves PDF).

### 18. Super Admin console
1. **Regulators**: open HEC, its framework versions and rule documents; upload a rule document (any sample PDF).
2. **Universities**: create a new sample university, allocate a primary regulator, switch a framework on.
3. **Activity**: your sign-in and changes are listed.
4. A university account cannot open `/platform` (it is sent to the console sign-in), and the Super Admin cannot open a university's evidence.

### 19. Isolation between universities (any two accounts)
1. As `qa@demo` note an evidence code and a finding code. As `qa@demo-uk`, open `/evidence` and `/audits`: neither appears. Paste Al Noor's finding URL (`/audits?finding=<id>`): not found.

## 6. Who may do what (quick reference)

| Role | Edit records | Approve | Review AI verdicts | Administer | Sees |
|---|---|---|---|---|---|
| QA Director | yes | yes | yes | yes | whole university |
| Dean | yes | yes | yes | no | programmes of their college; quality record university-wide |
| Programme Coordinator | yes | no | yes | no | their programmes; quality record university-wide |
| Faculty | yes | no | no | no | courses they teach; university-wide audits only |
| External Reviewer | no | no | no | no | whole university, read-only, until access ends |
| University Admin | no | no | no | yes | whole university, administration |

Details: `docs\features\auth-and-roles.md`.

## 7. Automated checks

From the repository folder, in Git Bash (they are the same checks Claude runs before each push):

| Check | Command |
|---|---|
| API and worker tests | `cd deploy/vm && bash scripts/test-backend.sh` |
| Frontend lint, types, build and Playwright | `cd frontend && pnpm check` |
| Every screen as every seeded role (en and ar) | `cd frontend && node scripts/stack-crawl-check.mjs --walkthrough demo,demo-ksa` |
| The closing-the-loop exit test (also risks and the mock review) | `cd frontend && node scripts/stack-loop-check.mjs` |
| Every button on every screen as nine walkthrough accounts (dialogs opened and sent empty; destructive buttons such as delete, suspend, approve and publish are never pressed) | `cd frontend && node scripts/stack-buttons-check.mjs` |
| The Moodle connector against a real Moodle 5.0 (test only; steps at the top of `deploy/test/moodle/compose.yaml`; the sync adds Moodle marks to the demo CS101, next to its CSV marks) | `cd frontend && node scripts/stack-moodle-check.mjs` |
| Attacks as an outsider, the External Reviewer and another university: every route signed out, every write with no rights, ids from one university replayed by another (both ways), CSRF, cookies, sign-out, SQL and script injection, Moodle addresses inside the network, forged hosts, open redirects, leaked errors, rate limits | `cd frontend && node scripts/stack-security-check.mjs` |
| Screen load times and the API under 10, 25 and 50 simultaneous users (read-only), with container CPU and memory | `cd frontend && node scripts/stack-performance-check.mjs` |
| Other end-to-end checks | `deploy/vm/README.md`, table "Check" |
| No personal data or document text in the logs | `cd deploy/vm && bash scripts/check-logs.sh` |

The stack checks use their own `stack.*@example.edu` accounts (`deploy/vm/README.md`) and delete what they create. The buttons check is the exception: it signs in as the walkthrough accounts and saves some forms unchanged, which adds audit entries; run `eqms.ps1 reset` afterwards for pristine data.

## 8. What cannot be tested locally

| Area | Why | How it is covered |
|---|---|---|
| Real email delivery | `NOTIFIER=outbox`: nothing is sent | `outbox` shows every message; on the VM `NOTIFIER=smtp` and `python -m app.cli mail-test --to <address>` |
| Real Gemini verdicts, tags and assistant answers | paid; off by default (rule 3.2.7) | the demo provider is deterministic; section 9 to switch Gemini on; run the evaluation set before trusting it |
| Single sign-on with a real identity provider | needs the university's provider | `deploy/test/sso` (Dex stand-in, test only) runs in the SSO stack check; one supervised real sign-in before an SSO customer goes live |
| The VM's network, firewall, systemd timers and backups to `/srv` | Windows workstation | `deploy/vm/OPERATIONS.md`; the restore drill is repeated on the VM after the first deploy |
| Daily reminders on a timer | no systemd here | run them by hand: `docker compose run --rm --no-deps api python -m app.cli send-action-reminders` (also `send-expiry-reminders`, `send-access-reminders`) |
| Moodle (grades, last access, nightly sync) | needs a real Moodle site and token; the outbound guard refuses local addresses | `api/tests/test_moodle.py` runs against a fake Moodle answering as 4.5; Moodle's XML export and the attendance CSV work locally (**Outcomes → Moodle**); connect a real site, read-only token, with the first customer |
| Real data | the real-data gate stays closed (`REAL_DATA_ALLOWED=false`) | `docs/pilot/README.md` |
| A phone on the network | `eqms.localhost` resolves only on this machine | DevTools device mode at 360 px |

## 9. Turning on Gemini (Vertex AI) with Application Default Credentials

Only after the owner has created the project and enabled Vertex AI (`deploy/vm/README.md`, "AI evaluation"). It costs money per call.

1. Install the Google Cloud CLI, then `gcloud auth application-default login` and `gcloud auth application-default set-quota-project <project>`. This writes `%APPDATA%\gcloud\application_default_credentials.json`; no key file is created.
2. In `deploy\vm\.env`: `LLM_PROVIDER=gemini`, `GCP_PROJECT_ID`, `GCP_LOCATION` (for example `me-central1`), `VERTEX_MODEL_EXTRACT`, `VERTEX_MODEL_EVALUATE`, `VERTEX_MODEL_EMBED` (768 dimensions).
3. `cd deploy\vm` then `docker compose -f docker-compose.yml -f ..\local\gemini-adc.yml up -d --no-build worker`. The override mounts the credentials file into the worker, read-only.
4. Upload one sample and evaluate one criterion. Token counts and cost per university come from `GET /v1/ai/usage` and the evaluation report (step 5).
5. Run the evaluation set: `docker compose exec worker python -m worker.evalset.run --provider gemini --parallel 10`, and check the Arabic rows separately (rule 3.5).
6. To go back: `LLM_PROVIDER=demo`, then `docker compose up -d --no-build worker` without the override.

## 9b. Turning on Groq with an API key

Groq has a free tier; document text goes to Groq in the US, so synthetic data only.

1. In `deploy\vm\.env`: `LLM_PROVIDER=groq` and `GROQ_API_KEY=<key>` (several keys comma-separated). Everything else has defaults; see `.env.example`.
2. `cd deploy\vm` then `docker compose up -d --no-build worker`.
3. Upload a sample, run analysis, evaluate a criterion, ask the assistant.
4. Evaluation set: `docker compose exec worker python -m worker.evalset.run --provider groq --parallel 10`.
5. To go back: `LLM_PROVIDER=demo`, then restart the worker.

## 10. Troubleshooting

| Symptom | Fix |
|---|---|
| "Docker is not running" | start Docker Desktop and wait for "Engine running" |
| The first build stops with a network error | run `start -Build` again; the frontend install retries slowly on a weak connection |
| A container is not healthy | `status`, then `logs -Service <name>`; `reset` if the data no longer matters |
| "Too many sign-in links" | `docker compose restart api` in `deploy\vm` |
| Port 8443 or 8080 is taken | change `HTTPS_PORT`/`HTTP_PORT` and `PUBLIC_URL` in `deploy\vm\.env`, then `start` |
| Codes in the scripts do not match | `reset` for a clean database |
