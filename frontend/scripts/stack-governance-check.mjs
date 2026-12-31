// Phase 10 stack check (GOV-1, governance and vendors), through the screens of a running stack (outbox notifier).
// The QA Director adds a committee with Stack Faculty as secretary and publishes it, records a meeting (the
// privacy notice shows in the minutes editor), adds an overdue action owned by Stack Faculty and approves the
// minutes, which are then final. The overdue action shows on the dashboard and in the bell. Stack Faculty marks it
// done. A policy with an unknown evidence code is refused, then saved, approved (review due soon) and published; a
// decision is recorded; a vendor with old due diligence shows as expired. The administrator turns the public page
// on: an anonymous visitor sees the published policy and committee with the chair's title and no names; turned off,
// the page is not found, like an unknown one. Phase 11: a strategic goal measured by a sample KPI, an approval chain
// decided step by step, a course chain that only someone with the course in scope may decide, and a saved report.
// Run from frontend/: node scripts/stack-governance-check.mjs.
// Everything the check created is deleted at the end and the public page setting is restored.
import './localhost-dns.mjs'
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const CODE = `CHK${Date.now().toString(36).toUpperCase()}`
const COMMITTEE = `Check council ${CODE}`
const POLICY = `Check policy ${CODE}`
const VENDOR = `Check vendor ${CODE}`
const ACTION = `Check action ${CODE}`
const GOAL = `Check goal ${CODE}`
const CHAIN = `Check chain ${CODE}`
const REPORT = `Check report ${CODE}`
const MINUTES = `Minutes of the check meeting ${CODE}. The council agreed one action.`
const FACULTY = 'stack.faculty@example.edu'
const QA = 'stack.qa@example.edu'
const SLUG = 'demo'
const step = (m) => console.log('ok -', m)
const fail = (m) => {
  throw new Error(m)
}
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

const psql = (sql) => execSync(`docker compose exec -T db psql -U postgres -d eqms -Atqc "${sql}"`, { cwd: VM }).toString().trim()
const UNIVERSITY = `(SELECT id FROM universities WHERE slug = '${SLUG}')`
const before = psql(`SELECT enabled || '|' || coalesce(contact, '') FROM transparency_settings WHERE university_id = ${UNIVERSITY}`)

function cleanup() {
  psql(`DELETE FROM committees WHERE name = '${COMMITTEE}'`)
  psql(`DELETE FROM policies WHERE title = '${POLICY}'`)
  psql(`DELETE FROM vendors WHERE name = '${VENDOR}'`)
  psql(`DELETE FROM strategic_goals WHERE title = '${GOAL}'`)
  psql(`DELETE FROM workflow_runs WHERE template_id IN (SELECT id FROM workflow_templates WHERE name LIKE '${CHAIN}%')`)
  psql(`DELETE FROM workflow_templates WHERE name LIKE '${CHAIN}%'`)
  psql(`DELETE FROM saved_reports WHERE name = '${REPORT}'`)
  if (before) {
    const [enabled, contact] = before.split('|')
    psql(`UPDATE transparency_settings SET enabled = ${enabled === 't'}, contact = ${contact ? `'${contact}'` : 'NULL'} WHERE university_id = ${UNIVERSITY}`)
  } else {
    psql(`DELETE FROM transparency_settings WHERE university_id = ${UNIVERSITY}`)
  }
}

process.on('uncaughtException', (e) => {
  console.error(
    'FAIL -',
    String(e?.message ?? e)
      .replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>')
      .replace(/(eqms_[a-z]+)=[^\s;]+/g, '$1=<redacted>'),
  )
  try {
    cleanup()
  } catch {}
  process.exit(1)
})

function linkFor(email) {
  const out = execSync('docker compose exec -T api tail -40 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  const mail = out
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
    .filter((m) => m.to === email && m.kind === 'login_link')
    .at(-1)
  return mail ? { at: mail.sent_at, link: mail.body.match(/https:\/\/\S+#token=[A-Za-z0-9_-]+/)[0] } : null
}

async function signIn(browser, email) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // The unknown evidence code is a deliberate 404; the browser logs it as a failed resource.
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('status of 404') && errors.push(m.text()))
  const previous = linkFor(email)?.at
  await page.goto(`${BASE}/sign-in`)
  await page.getByLabel('Work email').fill(email)
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
  await page.getByText(/expires after 15 minutes/).waitFor()
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(250)
    const found = linkFor(email)
    if (found && found.at !== previous) {
      await page.goto(found.link)
      await page.waitForURL(`${BASE}/dashboard`)
      return { page, errors }
    }
  }
  fail(`no sign-in link for ${email}`)
}

const browser = await chromium.launch()
const qa = await signIn(browser, QA)
const page = qa.page

// 1. A committee with an account-linked secretary, published.
await page.goto(`${BASE}/governance`)
await page.getByRole('tab', { name: 'Committees' }).click()
await page.getByRole('button', { name: 'Add committee' }).click()
let dialog = page.getByRole('dialog')
await dialog.getByLabel('Name', { exact: true }).fill(COMMITTEE)
await dialog.getByLabel('Purpose').fill('Checks the governance module.')
await dialog.getByLabel('Chair (title, not a name)').fill('Vice Rector for Quality')
await dialog.getByRole('button', { name: 'Save' }).click()
await page.getByText(`${COMMITTEE} saved.`).waitFor()
const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: COMMITTEE }) })
await card.getByRole('button', { name: 'Add member' }).click()
const memberForm = card.getByRole('form', { name: 'Add member' })
await memberForm.getByLabel('Account').selectOption({ label: 'Stack Faculty' })
await memberForm.getByLabel('Role on the committee').selectOption('secretary')
await memberForm.getByRole('button', { name: 'Add member' }).click()
await card.getByText('Stack Faculty').waitFor()
await card.getByRole('button', { name: 'Publish' }).click()
await page.getByText(`${COMMITTEE} is on the public page.`).waitFor()
step('committee added with Stack Faculty as secretary, and published')

// 2. A meeting: privacy notice, an overdue action owned by Stack Faculty, minutes approved and final.
await page.getByRole('tab', { name: 'Minutes' }).click()
await page.getByRole('button', { name: 'Record a meeting' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Committee').selectOption({ label: COMMITTEE })
await dialog.getByLabel('Held on').fill(day(-30))
await dialog.getByLabel('Attendees').fill('5')
await dialog.getByText('Do not enter personal data in the minutes beyond the names of those who attended.', { exact: false }).waitFor()
await dialog.getByLabel('Minutes').fill(MINUTES)
await dialog.getByRole('button', { name: 'Save' }).click()
await page.getByText('Minutes saved.').waitFor()
const meeting = page.getByRole('article').filter({ hasText: MINUTES })
await meeting.getByRole('button', { name: 'Add action' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Action', { exact: true }).fill(ACTION)
await dialog.getByLabel('Linked account').selectOption({ label: 'Stack Faculty' })
await dialog.getByLabel('Due', { exact: true }).fill(day(-2))
await dialog.getByRole('button', { name: 'Save' }).click()
await page.getByText('Action saved.').waitFor()
await meeting.getByText('Overdue').waitFor()
await meeting.getByRole('button', { name: 'Approve minutes' }).click()
await page.getByText('Minutes approved.').waitFor()
await meeting.getByText('These minutes are final.', { exact: false }).waitFor()
if (await meeting.getByRole('button', { name: 'Edit' }).count()) fail('approved minutes can still be edited')
if (await meeting.getByRole('button', { name: 'Add action' }).count()) fail('approved minutes still take actions')
step('meeting recorded with the privacy notice; overdue action added; minutes approved and final')

// 3. The overdue action shows with the overdue actions on the dashboard, and in the bell.
await page.goto(`${BASE}/dashboard`)
await page.getByTestId('overdue-actions').getByText(`${COMMITTEE} · ${ACTION}`, { exact: false }).waitFor()
await page.getByRole('button', { name: 'Notifications' }).click()
await page.getByRole('region', { name: 'Notifications' }).getByText(`${COMMITTEE}: ${ACTION} was due on`, { exact: false }).waitFor()
await page.keyboard.press('Escape')
step('the overdue meeting action is on the dashboard and in the bell')

// 4. Stack Faculty, the linked owner, marks it done.
const faculty = await signIn(browser, FACULTY)
await faculty.page.goto(`${BASE}/governance?tab=minutes`)
const own = faculty.page.getByRole('listitem').filter({ hasText: ACTION })
await own.getByRole('button', { name: 'Mark done' }).click()
await faculty.page.getByText('Action saved.').waitFor()
await own.getByText('Done by Stack Faculty', { exact: false }).waitFor()
step('Stack Faculty marked their action done')

// 5. A policy: unknown evidence code refused, then saved, approved (review due soon) and published.
await page.goto(`${BASE}/governance?tab=policies`)
await page.getByRole('button', { name: 'Add policy' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Title').fill(POLICY)
await dialog.getByLabel('Category').fill('Quality')
await dialog.getByLabel('Owner name').fill('QA Office')
await dialog.getByLabel('Review due').fill(day(30))
await dialog.getByLabel('Summary').fill('A short summary for the check.')
await dialog.getByLabel('Evidence code (optional)').fill('EV-99999')
await dialog.getByRole('button', { name: 'Save' }).click()
await dialog.getByText('No evidence record has this code.').waitFor()
await dialog.getByLabel('Evidence code (optional)').fill('')
await dialog.getByRole('button', { name: 'Save' }).click()
await page.getByText(/^POL-\d{3} saved\.$/).waitFor()
const policy = page.getByRole('article').filter({ has: page.getByRole('heading', { name: POLICY }) })
if (!(await policy.getByRole('button', { name: 'Publish' }).isDisabled())) fail('an unapproved policy can be published')
await policy.getByRole('button', { name: 'Approve version 1.0' }).click()
await page.getByText('Version 1.0 approved.').waitFor()
await policy.getByText('Review due soon').waitFor()
await policy.getByRole('button', { name: 'Publish' }).click()
await page.getByText(/is on the public page\.$/).waitFor()
step('policy: unknown evidence code refused; approved (review due soon) and published')

// 6. A decision of the committee.
await page.getByRole('tab', { name: 'Decisions' }).click()
await page.getByRole('button', { name: 'Record a decision' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Committee').selectOption({ label: COMMITTEE })
await dialog.getByLabel('Decided on').fill(day(-30))
await dialog.getByLabel('Decision').fill(`Adopt the check plan ${CODE}.`)
await dialog.getByLabel('Rationale').fill('Needed for the check.')
await dialog.getByRole('button', { name: 'Save' }).click()
await page.getByText(/^D-\d{3} saved\.$/).waitFor()
step('decision recorded')

// 6b. Strategy (phase 11): a goal owned by Stack Faculty, measured by a sample KPI, then achieved.
const [kpiId, kpiCode, kpiOnTarget] = psql(
  `SELECT k.id || '|' || k.code || '|' || CASE WHEN (k.direction = 'higher' AND v.value >= k.target) OR (k.direction = 'lower' AND v.value <= k.target) THEN 'on' ELSE 'off' END ` +
    `FROM kpis k JOIN LATERAL (SELECT value FROM kpi_values WHERE kpi_id = k.id ORDER BY position DESC LIMIT 1) v ON true ` +
    `WHERE k.university_id = ${UNIVERSITY} AND k.retired_at IS NULL ORDER BY k.code LIMIT 1`,
).split('|')
// The check deletes its goal afterwards, so the code comes round again: read only this run's audit rows.
const goalSince = psql('SELECT now()')
await page.goto(`${BASE}/governance?tab=strategy`)
await page.getByRole('button', { name: 'Add goal' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Goal', { exact: true }).fill(GOAL)
const goalOwner = dialog.getByLabel('Owner', { exact: true })
await goalOwner.locator('option', { hasText: 'Stack Faculty' }).first().waitFor({ state: 'attached' })
await goalOwner.selectOption({ label: 'Stack Faculty' })
await dialog.getByLabel('From').fill(day(-30))
await dialog.getByLabel('Until').fill(day(700))
await dialog.getByRole('button', { name: 'Save goal' }).click()
const added = page.getByText(/^G-\d{2} added\.$/)
await added.waitFor()
const goalCode = (await added.innerText()).slice(0, 4)
const goalCard = page.getByRole('listitem').filter({ hasText: GOAL })
await goalCard.getByText('Not measured yet: no linked KPI has a value.').waitFor()
await goalCard.getByLabel('Link a KPI').selectOption(kpiId)
await goalCard.getByRole('button', { name: 'Link', exact: true }).click()
await goalCard.getByRole('button', { name: `Unlink ${kpiCode}` }).waitFor()
await goalCard.getByText(kpiOnTarget === 'on' ? '1 of 1 measured KPIs on target' : '0 of 1 measured KPIs on target').waitFor()
await goalCard.getByRole('progressbar', { name: `Progress of ${goalCode}` }).waitFor()
await goalCard.getByRole('button', { name: `Edit ${goalCode}` }).click()
await page.getByRole('dialog').getByLabel('Status').selectOption('achieved')
await page.getByRole('dialog').getByRole('button', { name: 'Save goal' }).click()
await goalCard.getByText('Achieved', { exact: true }).waitFor()
const goalAudit = psql(`SELECT string_agg(action, ',' ORDER BY created_at) FROM audit_log WHERE target_type = 'strategicGoal' AND target_id = '${goalCode}' AND created_at >= '${goalSince}'`)
if (goalAudit !== 'goalAdded,goalKpiLinked,goalUpdated') fail(`strategy audit: ${goalAudit}`)
// A save based on an old read is refused instead of overwriting (409 goal_changed); a time without a zone is 422.
// Neither changes the goal, so the audit above stays as it is.
const goalRow = (await api(page, '/governance/strategy')).data.find((g) => g.code === goalCode)
const goalBody = { title: GOAL, ownerId: goalRow.ownerId, startsOn: goalRow.startsOn, endsOn: goalRow.endsOn, status: 'achieved' }
const staleGoal = await api(page, `/governance/strategy/${goalRow.id}`, 'PUT', { ...goalBody, title: `${GOAL} (stale)`, updatedAt: '2020-01-01T00:00:00Z' })
if (staleGoal.status !== 409 || staleGoal.data.error !== 'goal_changed') fail(`stale goal save: ${staleGoal.status}`)
const naiveGoal = await api(page, `/governance/strategy/${goalRow.id}`, 'PUT', { ...goalBody, updatedAt: '2020-01-01T00:00:00' })
if (naiveGoal.status !== 422) fail(`goal save with a time without a zone: ${naiveGoal.status}`)
step(`strategy ${goalCode}: owned by Stack Faculty, measured by ${kpiCode} (${kpiOnTarget} target), achieved; audited`)

// 6c. Workflows (phase 11, slice 9): the QA Director defines a two-step chain (record type "other", no code) and
// starts it; Stack Faculty sees it in the bell and approves the first step; the QA Director cannot decide the second
// (they started it) so the chain is cancelled. Then a saved report counts the university's criteria by status.
await page.goto(`${BASE}/governance?tab=workflows`)
await page.getByRole('button', { name: 'Add approval chain' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Name', { exact: true }).fill(CHAIN)
await dialog.getByLabel('Record type').selectOption('other')
await dialog.getByLabel('1. Step').fill('Course lead review')
await dialog.getByLabel('Decided by').selectOption('faculty')
await dialog.getByRole('button', { name: 'Add step' }).click()
await dialog.getByLabel('2. Step').fill('QA sign-off')
await dialog.getByLabel('Decided by').nth(1).selectOption('qaDirector')
await dialog.getByRole('button', { name: 'Save' }).click()
await page.getByText('Approval chain saved.').waitFor()
await page.getByRole('button', { name: 'Start a workflow' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Approval chain').selectOption({ label: `${CHAIN} · Other` })
await dialog.getByLabel('Record code').waitFor({ state: 'detached' })
await dialog.getByLabel('What is being approved').fill(`Check approval ${CODE}`)
await dialog.getByRole('button', { name: 'Start', exact: true }).click()
const startedToast = page.getByText(/^WF-\d{3} started\.$/)
await startedToast.waitFor()
const runCode = (await startedToast.innerText()).slice(0, 6)
await faculty.page.goto(`${BASE}/dashboard`)
await faculty.page.getByRole('button', { name: 'Notifications' }).click()
await faculty.page.getByRole('link', { name: new RegExp(`${runCode} Check approval ${CODE} is waiting for your decision`) }).click()
await faculty.page.waitForURL(/tab=workflows/)
const facultyRun = faculty.page.getByTestId('workflow-run').filter({ hasText: runCode })
await facultyRun.getByRole('button', { name: 'Approve step' }).click()
await faculty.page.getByRole('dialog').getByRole('button', { name: 'Approve step' }).click()
await faculty.page.getByText(`Step approved on ${runCode}.`).waitFor()
await page.reload()
await page.getByRole('button', { name: 'Running' }).click()
const qaRun = page.getByTestId('workflow-run').filter({ hasText: runCode })
await qaRun.getByText('Stack Faculty').waitFor()
if (await qaRun.getByRole('button', { name: 'Approve step' }).count()) fail('the starter can decide their own chain')
await qaRun.getByRole('button', { name: 'Cancel workflow' }).click()
await page.getByText(`${runCode} cancelled.`).waitFor()
const runAudit = psql(`SELECT string_agg(action, ',' ORDER BY created_at) FROM audit_log WHERE target_type = 'workflowRun' AND target_id = '${runCode}' AND created_at >= '${goalSince}'`)
if (runAudit !== 'workflowStarted,workflowStepDecided,workflowCancelled') fail(`workflow audit: ${runAudit}`)
step(`workflow ${runCode}: bell for Stack Faculty, step approved, not decidable by its starter, cancelled; audited`)

// 6d. Workflow scope (AUTH-2, QA and security review): a course chain is pinned to one offering at start and only
// someone with that course in scope decides it. Stack Faculty do not teach the course, so for them the chain is not
// decidable, not in the bell, and a decision is 404 not_found. Over the API, as the screens send it.
async function api(who, path, method = 'GET', data) {
  const token = (await (await who.request.post(`${BASE}/api/v1/auth/csrf`)).json()).csrfToken
  const res = await who.request.fetch(`${BASE}/api/v1${path}`, { method, data, headers: { 'x-csrf-token': token } })
  return { status: res.status(), data: res.status() === 204 ? null : await res.json() }
}
const [courseId, courseCode, offerings] = psql(
  `SELECT c.id || '|' || c.code || '|' || (SELECT count(*) FROM courses d WHERE d.university_id = c.university_id AND upper(d.code) = upper(c.code)) ` +
    `FROM courses c WHERE c.university_id = ${UNIVERSITY} AND c.instructor_id IS DISTINCT FROM (SELECT id FROM users WHERE email = '${FACULTY}') ORDER BY c.code LIMIT 1`,
).split('|')
if (!courseId) fail('no demo course to start a course chain on')
const courseChain = await api(page, '/governance/workflows/templates', 'POST', { name: `${CHAIN} course`, targetType: 'course', steps: [{ name: 'Course lead review', role: 'faculty' }] })
if (courseChain.status !== 201) fail(`course chain: ${courseChain.status}`)
const courseTemplate = courseChain.data.find((t) => t.name === `${CHAIN} course`).id
const startBody = { templateId: courseTemplate, targetCode: courseCode, title: `Check course approval ${CODE}` }
if (Number(offerings) > 1) {
  const unpinned = await api(page, '/governance/workflows/runs', 'POST', startBody)
  if (unpinned.status !== 422 || unpinned.data.error !== 'course_offering_required') fail(`course chain without courseId: ${unpinned.status}`)
}
const courseRun = await api(page, '/governance/workflows/runs', 'POST', { ...startBody, courseId })
if (courseRun.status !== 201) fail(`course chain start: ${courseRun.status} ${JSON.stringify(courseRun.data)}`)
const listed = (await api(faculty.page, '/governance/workflows/runs')).data.find((r) => r.code === courseRun.data.code)
if (!listed || listed.canDecide) fail('Stack Faculty may decide a course chain on a course they do not teach')
const bell = (await api(faculty.page, '/notifications')).data
if (bell.some((n) => n.kind === 'workflowWaiting' && n.code === courseRun.data.code)) fail('an out-of-scope chain is in the bell')
const decided = await api(faculty.page, `/governance/workflows/runs/${courseRun.data.id}/decision`, 'POST', { decision: 'approved' })
if (decided.status !== 404 || decided.data.error !== 'not_found') fail(`out-of-scope decision: ${decided.status}`)
const cancelled = await api(page, `/governance/workflows/runs/${courseRun.data.id}/cancel`, 'POST', {})
if (cancelled.status !== 200) fail(`course chain cancel: ${cancelled.status}`)
step(`course chain ${courseRun.data.code} on ${courseCode}: pinned to one offering; not decidable, not in the bell and 404 for Stack Faculty`)

await page.goto(`${BASE}/reports`)
await page.getByLabel('Records').selectOption('criteria')
await page.getByLabel('Count by').selectOption('status')
await page.getByRole('button', { name: 'Run report' }).click()
await page.getByText(/^Records found: \d+/).waitFor()
await page.getByRole('list', { name: 'Counts' }).waitFor()
await page.getByLabel('Report name').fill(REPORT)
await page.getByRole('button', { name: 'Save report' }).click()
await page.getByText(`Saved “${REPORT}”.`).waitFor()
const [reportDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()])
if (!(await reportDownload.path())) fail('no report export')
await page.evaluate(() => { document.cookie = 'eqms-locale=ar; path=/' })
await page.reload()
await page.getByRole('heading', { level: 1, name: 'التقارير' }).waitFor()
await page.getByRole('button', { name: new RegExp(`^${REPORT}`) }).waitFor()
await page.evaluate(() => { document.cookie = 'eqms-locale=en; path=/' })
const reportAudit = psql(`SELECT count(*) FROM audit_log WHERE action IN ('reportSaved', 'dataExported') AND created_at >= '${goalSince}' AND (target_type = 'savedReport' OR target_id = 'report:criteria')`)
if (reportAudit !== '2') fail(`report audit: ${reportAudit}`)
step('report: criteria counted by status, saved, exported (audited), listed in Arabic')

// 7. A vendor whose due diligence is more than 12 months old.
await page.goto(`${BASE}/vendors`)
await page.getByRole('button', { name: 'Add vendor' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Name', { exact: true }).fill(VENDOR)
await dialog.getByLabel('Service').fill('Check service')
await dialog.getByLabel('Owner name').fill('IT Office')
await dialog.getByLabel('Risk').selectOption('high')
await dialog.getByLabel('Next review').fill(day(-1))
await dialog.getByLabel('Due diligence').selectOption('complete')
await dialog.getByLabel('Completed on').fill(day(-400))
await dialog.getByLabel('Contract ends (optional)').fill(day(45))
await dialog.getByRole('button', { name: 'Save' }).click()
await page.getByText(`${VENDOR} saved.`).waitFor()
const row = page.getByRole('row').filter({ hasText: VENDOR })
for (const text of ['Expired', 'Ending soon', 'Review overdue']) await row.getByText(text, { exact: true }).waitFor()
step('vendor: due diligence expired, contract ending soon, review overdue')

// 8. The public page: off is "not found"; on, it shows only what was published, with no names.
const visitor = await browser.newContext({ ignoreHTTPSErrors: true })
const anon = await visitor.newPage()
psql(`DELETE FROM transparency_settings WHERE university_id = ${UNIVERSITY}`)
if ((await anon.goto(`${BASE}/transparency/${SLUG}`)).status() !== 404) fail('a switched-off page is public')
await page.goto(`${BASE}/governance?tab=publicPage`)
await page.getByLabel('Contact email').fill('quality@example.edu')
await page.getByRole('button', { name: 'Turn on' }).click()
await page.getByText('Public page settings saved.').waitFor()
await page.getByText('Public page is on').waitFor()
if ((await anon.goto(`${BASE}/transparency/${SLUG}`)).status() !== 200) fail('the public page is not served')
await anon.getByRole('heading', { level: 1 }).waitFor()
await anon.getByText(POLICY).waitFor()
await anon.getByRole('heading', { name: COMMITTEE }).waitFor()
await anon.getByRole('listitem').filter({ hasText: COMMITTEE }).getByText('Chaired by the Vice Rector for Quality').waitFor()
await anon.getByText('Email quality@example.edu').waitFor()
const publicText = await anon.locator('main').innerText()
for (const hidden of ['Stack Faculty', 'Academic Board', 'Data Protection Policy', 'Academic Integrity Policy']) {
  if (publicText.includes(hidden)) fail(`the public page shows ${hidden}`)
}
await page.getByRole('button', { name: 'Turn off' }).click()
await page.getByText('Public page is off').waitFor()
const off = await anon.goto(`${BASE}/transparency/${SLUG}`)
const unknown = await anon.goto(`${BASE}/transparency/no-such-university`)
if (off.status() !== 404 || unknown.status() !== 404) fail('switched-off and unknown pages differ')
await visitor.close()
step('public page: off is 404 like an unknown slug; on, it shows only published items, no names')

// 9. The audit log records the actions with codes and counts only.
const audit = psql(
  "SELECT string_agg(DISTINCT action, ',' ORDER BY action) FROM audit_log WHERE created_at > now() - interval '15 minutes' " +
    "AND action IN ('committeeCreated','memberAdded','committeePublished','meetingCreated','meetingActionAdded','minutesApproved'," +
    "'meetingActionDone','policyCreated','policyVersionApproved','policyPublished','decisionRecorded','vendorAdded','transparencyChanged')",
)
if (audit.split(',').length !== 13) fail(`audit: ${audit}`)
if (psql(`SELECT count(*) FROM audit_log WHERE details::text LIKE '%${CODE}%' OR details::text LIKE '%example.edu%'`) !== '0') {
  fail('minutes, names or the contact address in the audit log')
}
step('audit log records all thirteen governance actions, without minutes text or the contact address')

const errors = [...qa.errors, ...faculty.errors]
if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
await browser.close()
cleanup()
step('cleaned up')
