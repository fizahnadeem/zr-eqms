// Phase 7 stack check (OBE-1, OBE-2, CRS-1), through the screens of a running stack (outcome notifier):
// a fresh copy of samples/outcomes/program.json is imported under its own code, both marks files are imported on
// the Outcomes screen, and every figure is compared with docs/evaluation/attainment-worked-example.md. Then a
// mapping edit, a refused file, a course file completed, approved, locked and printed, roles and Arabic.
// Run from frontend/: node scripts/stack-outcomes-check.mjs. The check programme is deleted at the end.
import './localhost-dns.mjs'
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const SAMPLES = new URL('../../samples/outcomes/', import.meta.url)
const CODE = `CHK${Date.now().toString(36).toUpperCase()}`
const NAME = `Outcomes check ${CODE}`
const step = (m) => console.log('ok -', m)
const fail = (m) => {
  throw new Error(m)
}
process.on('uncaughtException', (e) => {
  console.error('FAIL -', String(e?.message ?? e).replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>'))
  cleanup()
  process.exit(1)
})

const state = { evidence: null }
function cleanup() {
  if (state.evidence) {
    execSync(`docker compose exec -T db psql -U postgres -d eqms -qc "DELETE FROM documents WHERE code = '${state.evidence}' AND title LIKE 'Outcomes check evidence%'"`, { cwd: VM })
  }
  execSync(`docker compose exec -T db psql -U postgres -d eqms -qc "DELETE FROM programs WHERE code = '${CODE}'"`, { cwd: VM })
  execSync(`docker compose exec -T db psql -U postgres -d eqms -qc "DELETE FROM colleges WHERE code = '${CODE}'"`, { cwd: VM })
}

function linkFor(email) {
  const out = execSync('docker compose exec -T api tail -40 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  const mail = out.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.to === email && m.kind === 'login_link').at(-1)
  return mail ? { at: mail.sent_at, link: mail.body.match(/https:\/\/\S+#token=[A-Za-z0-9_-]+/)[0] } : null
}

async function signIn(browser, email) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Deliberate refusals the browser logs as failed resources: the bad marks file (422), the CLO edit of an approved
  // file (409) and an unknown evidence code (404).
  page.on('console', (m) => m.type() === 'error' && !/status of (404|409|422)/.test(m.text()) && errors.push(m.text()))
  const before = linkFor(email)?.at
  await page.goto(`${BASE}/sign-in`)
  await page.getByLabel('Work email').fill(email)
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
  await page.getByText(/expires after 15 minutes/).waitFor()
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(250)
    const found = linkFor(email)
    if (found && found.at !== before) {
      await page.goto(found.link)
      await page.waitForURL(`${BASE}/dashboard`)
      return { context, page, errors }
    }
  }
  fail(`no sign-in link for ${email}`)
}

const browser = await chromium.launch()
const qa = await signIn(browser, 'stack.qa@example.edu')
const { page } = qa
step('signed in as QA Director')

// Import the check programme over the API, as an administrator would (POST /v1/programs).
const program = { ...JSON.parse(readFileSync(new URL('program.json', SAMPLES), 'utf8')), code: CODE, name: NAME }
const csrf = (await (await page.request.post(`${BASE}/api/v1/auth/csrf`)).json()).csrfToken
const imported = await page.request.post(`${BASE}/api/v1/programs`, { data: program, headers: { 'x-csrf-token': csrf } })
if (imported.status() !== 201) fail(`program import ${imported.status()}`)
step(`programme ${CODE} imported (201)`)

await page.goto(`${BASE}/outcomes`)
await page.getByLabel('Program', { exact: true }).selectOption({ label: NAME })
await page.getByText('A student achieves an outcome with a score of 50% or more.').waitFor()
const ploTable = () => page.getByRole('tabpanel')
if ((await ploTable().getByText('No data').count()) !== 3) fail('PLOs should show "No data" before any marks')
step('before marks: every PLO shows "No data", not 0%')

// Marks import through the screen, one course at a time.
await page.getByRole('tab', { name: 'Marks import' }).click()
for (const [course, file] of [['CS101 · 2025-26 Fall', 'marks-cs101.csv'], ['CS201 · 2025-26 Spring', 'marks-cs201.csv']]) {
  await page.getByLabel('Course', { exact: true }).selectOption({ label: course })
  await page.getByLabel('CSV file').setInputFiles(fileURLToPath(new URL(file, SAMPLES)))
  await page.getByTestId('attainment-preview').waitFor()
  await page.getByRole('button', { name: 'Import marks' }).click()
  await page.getByText(/^Imported \d+ marks for \d+ students/).first().waitFor()
}
step('both marks files imported through the screen')

// The refused file: nothing changes, the reasons come with line numbers.
await page.getByLabel('Course', { exact: true }).selectOption({ label: 'CS101 · 2025-26 Fall' })
await page.getByLabel('Or paste the CSV').fill('student_id,course_code,assessment,clo_code,mark_percent\nS01,CS101,Quiz 1,CLO1,80\nS02,CS999,Quiz 1,CLO1,80\nS03,CS101,Quiz 1,CLO7,80')
await page.getByRole('button', { name: 'Import marks' }).click()
await page.getByText('Line 3: course code does not match the selected course').waitFor()
await page.getByText('Line 4: no such CLO in this course').waitFor()
await page.getByText(/Last import .*: 14 marks, 5 students/).waitFor()
step('a file with bad rows is refused with line numbers; the earlier 14 marks stay')

// Every figure of the worked example, as shown.
const cellText = async (rowName, column) => {
  const row = page.getByRole('row').filter({ hasText: rowName })
  return (await row.locator('td').nth(column).innerText()).replace(/\s+/g, ' ').trim()
}
await page.getByRole('tab', { name: 'PLOs' }).click()
for (const [plo, value, ok] of [['PLO1', '65.0%', false], ['PLO2', '62.0%', false], ['PLO3', '66.7%', true]]) {
  const shown = await cellText(plo, 5)
  if (!shown.startsWith(value) || shown.includes('✓') !== ok) fail(`${plo}: shown "${shown}", expected ${value} ${ok ? 'attained' : 'below target'}`)
}
step('programme PLOs: 65.0% below, 62.0% below, 66.7% attained (R6, R7)')
await page.getByRole('tab', { name: 'CLOs' }).click()
const clos = await page.getByRole('tabpanel').getByRole('row').allInnerTexts()
for (const expected of [/CS101[\s\S]*CLO1[\s\S]*\t5\t\s*60\.0%/, /CS101[\s\S]*CLO2[\s\S]*\t5\t\s*80\.0%/, /CS201[\s\S]*CLO1[\s\S]*\t4\t\s*50\.0%/, /CS201[\s\S]*CLO2[\s\S]*\t3\t\s*66\.7%/, /CS201[\s\S]*CLO3[\s\S]*\t0\t\s*No data/]) {
  if (!clos.some((row) => expected.test(row))) fail(`CLO row missing: ${expected}`)
}
step('CLOs: 60.0 (5), 80.0 (5), 50.0 (4), 66.7 (3), CLO3 "No data" (R1-R4)')
await page.getByRole('tab', { name: 'Attainment' }).click()
await page.getByRole('tab', { name: 'Attainment', selected: true }).waitFor()
await page.getByRole('tabpanel').getByRole('row').filter({ hasText: 'CLO1' }).waitFor({ state: 'detached' })
const course101 = await page.getByRole('tabpanel').getByRole('row').filter({ hasText: 'CS101' }).innerText()
const course201 = await page.getByRole('tabpanel').getByRole('row').filter({ hasText: 'CS201' }).innerText()
if (!/65\.0%[\s\S]*80\.0%/.test(course101) || !/50\.0%[\s\S]*66\.7%/.test(course201)) fail(`course PLO figures: ${course101} | ${course201}`)
await page.getByRole('progressbar', { name: '2025-26 Fall: 72.5%' }).waitFor()
await page.getByRole('progressbar', { name: '2025-26 Spring: 58.3%' }).waitFor()
step('course PLOs 65.0/80.0 and 50.0/66.7; trend 72.5% then 58.3% (R5, R8)')

// Mapping edit: saved, audited, recalculated.
await page.getByRole('tab', { name: 'Mapping matrix' }).click()
const cell = page.getByLabel('CS101 CLO2 contributes to PLO1 at low strength')
await cell.selectOption('3')
await page.getByText('Mapping saved').first().waitFor()
await page.getByRole('tab', { name: 'PLOs' }).click()
if (!(await cellText('PLO1', 5)).startsWith('70.0%')) fail('PLO1 after mapping change should be 70.0%')
await page.getByRole('tab', { name: 'Mapping matrix' }).click()
await page.getByLabel('CS101 CLO2 contributes to PLO1 at high strength').selectOption('1')
await page.getByRole('tab', { name: 'PLOs' }).click()
await page.getByRole('row').filter({ hasText: 'PLO1' }).getByText('65.0%').waitFor()
step('mapping CS101 CLO2 to PLO1 high gives 70.0%; back to low gives 65.0%')

// Course file: draft from figures, save, checklist, approve, locked, print.
await page.goto(`${BASE}/course-files`)
const card = page.getByRole('listitem').filter({ hasText: CODE }).filter({ hasText: 'CS101' })
await card.getByRole('button', { name: /Open course file/ }).click()
await page.getByRole('button', { name: 'Draft from attainment figures' }).click()
const narrative = page.getByRole('textbox', { name: 'Course report' })
await page.waitForFunction(() => document.querySelector('#course-report-narrative')?.value.includes('CLO1: 60.0% of 5 students'))
if (!(await narrative.inputValue()).includes('PLO1 65.0%, PLO2 80.0%')) fail('draft lacks PLO figures')
await page.getByRole('button', { name: 'Save report' }).click()
await page.getByText('Report saved').first().waitFor()
if (await page.getByRole('button', { name: 'Approve report' }).isEnabled()) fail('approve enabled with required items left')
for (const item of ['Course outline', 'Weekly lecture plan', 'Attendance record', /Assessment instruments/, /Answer keys/, /Samples of student work/, 'Result sheet', 'CLO attainment analysis']) {
  await page.getByRole('checkbox', { name: item }).check()
  await page.getByRole('checkbox', { name: item }).locator('xpath=..').getByText(/Done by Stack QA/).waitFor()
}
await page.getByRole('button', { name: 'Approve report' }).click()
await page.getByText(/Approved by Stack QA on .*The file, its report and its marks are locked\./).waitFor()
if (!(await page.getByRole('checkbox', { name: 'Course outline' }).isDisabled())) fail('checklist editable after approval')
step('course file: draft from figures, saved, 8 required items done, approved and locked')

await page.getByRole('link', { name: 'Print or save as PDF' }).click()
await page.getByRole('heading', { level: 1, name: 'CS101 Programming Fundamentals' }).waitFor()
await page.getByText(/CLO1: 60\.0% of 5 students achieved it/).waitFor()
await page.emulateMedia({ media: 'print' })
if (await page.getByRole('navigation').first().isVisible()) fail('navigation visible when printing')
await page.emulateMedia({ media: 'screen' })
step('printable course file: heading, report, no navigation in print')

// Approved marks are locked on the Outcomes screen too.
// The app has rotated the CSRF token since; ask for a current one.
const fresh = (await (await page.request.post(`${BASE}/api/v1/auth/csrf`)).json()).csrfToken
const locked = await page.request.post(`${BASE}/api/v1/courses/${page.url().split('/').at(-2)}/marks`, {
  data: { csv: readFileSync(new URL('marks-cs101.csv', SAMPLES), 'utf8') },
  headers: { 'x-csrf-token': fresh },
})
if (locked.status() !== 409) fail(`marks after approval: ${locked.status()}`)
step('marks of an approved course are refused (409 course_file_locked)')
// The mapping is part of the approved figures too (QA review): CLO2 to PLO1, at the level it has now (low).
const programs = await (await page.request.get(`${BASE}/api/v1/programs`)).json()
const programId = (Array.isArray(programs) ? programs : programs.items ?? []).find((p) => p.name === NAME).id
const programDetail = await (await page.request.get(`${BASE}/api/v1/programs/${programId}`)).json()
const clo2 = programDetail.courses.find((c) => c.code === 'CS101').clos.find((c) => c.code === 'CLO2').id
const plo1 = programDetail.plos.find((p) => p.code === 'PLO1').id
const mapping = await page.request.put(`${BASE}/api/v1/clos/${clo2}/plos/${plo1}`, { data: { level: 1 }, headers: { 'x-csrf-token': fresh } })
if (mapping.status() !== 409 || (await mapping.json()).error !== 'course_file_locked') fail(`mapping after approval: ${mapping.status()}`)
step('a mapping change on an approved course file is refused (409 course_file_locked)')

// Phase 11, slice 5: a locked CLO, reopening with a note, checklist evidence, outcome edits and term dates.
const courseFileUrl = `${BASE}/course-files?id=${page.url().split('/').at(-2)}`
await page.goto(`${BASE}/outcomes`)
await page.getByLabel('Program', { exact: true }).selectOption({ label: NAME })
await page.getByRole('tab', { name: 'CLOs' }).click()
await page.getByRole('button', { name: 'Edit CS101 CLO1' }).click()
let dialog = page.getByRole('dialog')
await dialog.getByLabel('Target (%)').fill('65')
await dialog.getByRole('button', { name: 'Save changes' }).click()
await dialog.getByText('This course file is approved. An approver must reopen it before its outcomes change.').waitFor()
await dialog.getByRole('button', { name: 'Cancel' }).click()
step('editing a CLO of an approved course file is refused with the reason')

await page.goto(courseFileUrl)
await page.getByRole('button', { name: 'Reopen file' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Why it is reopened').fill('Marks for CS101 were re-checked.')
await dialog.getByRole('button', { name: 'Reopen file' }).click()
await page.getByText('Course file reopened.').first().waitFor()
await page.getByText(/Reopened by Stack QA on .*: Marks for CS101 were re-checked\./).waitFor()
if (await page.getByRole('checkbox', { name: 'Course outline' }).isDisabled()) fail('checklist still locked after reopening')
step('approver reopened the file with a note; it is editable again and shows the note')

const evidenceCsrf = (await (await page.request.post(`${BASE}/api/v1/auth/csrf`)).json()).csrfToken
const uploaded = await page.request.post(`${BASE}/api/v1/evidence`, {
  headers: { 'x-csrf-token': evidenceCsrf },
  multipart: {
    file: { name: 'en-policy.pdf', mimeType: 'application/pdf', buffer: readFileSync(new URL('../evidence/en-policy.pdf', SAMPLES)) },
    title: `Outcomes check evidence ${CODE}`,
    type: 'policy',
    program: 'BS Computer Science',
    owner: 'QA Office',
  },
})
if (uploaded.status() !== 201) fail(`evidence upload ${uploaded.status()}`)
const evidenceCode = (await uploaded.json()).id
state.evidence = evidenceCode
await page.reload()
await page.getByRole('button', { name: 'Evidence for Course outline' }).click()
await page.getByLabel('Evidence for Course outline').fill('EV-999999')
await page.getByRole('button', { name: 'Save', exact: true }).click()
await page.getByText('No evidence record EV-999999.').waitFor()
await page.getByLabel('Evidence for Course outline').fill(evidenceCode)
await page.getByRole('button', { name: 'Save', exact: true }).click()
await page.getByText('Evidence linked.').first().waitFor()
await page.getByRole('link', { name: evidenceCode }).first().waitFor()
step(`checklist item linked to ${evidenceCode}; an unknown code is refused`)

await page.goto(`${BASE}/outcomes`)
await page.getByLabel('Program', { exact: true }).selectOption({ label: NAME })
await page.getByRole('tab', { name: 'CLOs' }).click()
await page.getByRole('button', { name: 'Edit CS101 CLO1' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Target (%)').fill('65')
await dialog.getByRole('button', { name: 'Save changes' }).click()
await page.getByText('CS101 CLO1 saved.').first().waitFor()
await page.getByRole('tab', { name: 'PLOs' }).click()
await page.getByRole('button', { name: 'Edit PLO1' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Statement').fill('Apply computing knowledge to solve problems (edited by the check).')
await dialog.getByRole('button', { name: 'Save changes' }).click()
await page.getByRole('tabpanel').getByText('Apply computing knowledge to solve problems (edited by the check).').waitFor()
step('after reopening: CLO target changed to 65%; PLO1 statement edited')

const term = `Term ${CODE}`
await page.getByRole('tab', { name: 'Terms' }).click()
await page.getByRole('button', { name: 'Add a term' }).click()
await page.getByLabel('Term name').fill(term)
await page.getByLabel('Starts').fill('2031-09-01')
await page.getByLabel('Ends').fill('2031-08-01')
await page.getByRole('tabpanel').getByRole('button', { name: 'Save', exact: true }).click()
await page.getByText('Give a name and a start date; the end must come after the start.').waitFor()
await page.getByLabel('Ends').fill('2032-01-15')
await page.getByRole('tabpanel').getByRole('button', { name: 'Save', exact: true }).click()
await page.getByText(`Dates saved for ${term}.`).first().waitFor()
const termRows = await page.getByRole('tabpanel').getByRole('row').allInnerTexts()
const termAt = termRows.findIndex((row) => row.includes(term))
const firstUndated = termRows.findIndex((row) => row.includes('No dates'))
if (termAt < 0 || (firstUndated >= 0 && termAt > firstUndated)) fail(`dated terms should come before undated ones:\n${termRows.join('\n')}`)
await page.getByRole('button', { name: `Remove dates for ${term}` }).click()
await page.getByText(`Dates removed for ${term}.`).first().waitFor()
step('term dates: an end before the start is refused; a dated term is listed by date and removed')

// Arabic.
await qa.context.addCookies([{ name: 'eqms-locale', value: 'ar', url: BASE }])
await page.goto(`${BASE}/outcomes`)
await page.getByLabel('البرنامج', { exact: true }).selectOption({ label: NAME })
await page.getByRole('row').filter({ hasText: 'PLO3' }).getByText('66.7%').waitFor()
if ((await page.locator('html').getAttribute('dir')) !== 'rtl') fail('Arabic page not right-to-left')
step('Arabic: right-to-left, same figures')

// Audit.
await qa.context.clearCookies({ name: 'eqms-locale' })
await page.goto(`${BASE}/admin`)
await page.getByRole('tab', { name: 'Audit log' }).click()
for (const action of ['Imported a program', 'Imported marks', 'Changed CLO to PLO mapping', 'Saved course report', 'Approved course report', 'Reopened an approved course file', 'Edited an outcome statement or target', 'Set term dates', 'Removed term dates']) {
  await page.getByRole('row').filter({ hasText: action }).first().waitFor()
}
step('audit log: programme import, marks, mapping, report saved and approved')
if (qa.errors.length) fail(`page errors: ${qa.errors.join(' | ')}`)

// Phase 11, role scoping: colleges on the admin screen, and the instructor picker on the Outcomes screen.
await page.getByRole('tab', { name: 'Colleges' }).click()
await page.getByLabel('Code').fill(CODE)
await page.getByLabel('Name', { exact: true }).fill(`College ${CODE}`)
await page.getByRole('button', { name: 'Add college' }).click()
await page.getByRole('row').filter({ hasText: `College ${CODE}` }).waitFor()
await page.getByLabel(`College of ${NAME}`).selectOption({ label: `College ${CODE}` })
await page.getByText(`Moved ${CODE}.`).waitFor()
step('colleges: added one and moved the check programme into it')
const facultyName = execSync(
  `docker compose exec -T db psql -U postgres -d eqms -tAc "SELECT name FROM users WHERE email = 'stack.faculty@example.edu'"`,
  { cwd: VM },
).toString().trim()
await page.goto(`${BASE}/outcomes`)
await page.getByLabel('Program', { exact: true }).selectOption({ label: NAME })
await page.getByRole('tab', { name: 'Instructors' }).click()
await page.getByLabel('Instructor of CS201').selectOption({ label: facultyName })
await page.getByText('Saved the instructor of CS201.').waitFor()
step('instructors: CS201 linked to the faculty account')

// Faculty edit their own courses but do not approve; they do not see courses they do not teach.
const faculty = await signIn(browser, 'stack.faculty@example.edu')
await faculty.page.goto(`${BASE}/course-files`)
await faculty.page.getByRole('listitem').filter({ hasText: CODE }).filter({ hasText: 'CS201' }).getByRole('button', { name: /Open course file/ }).click()
await faculty.page.getByText('Only QA Directors and Deans can approve course reports.').waitFor()
if (await faculty.page.getByRole('button', { name: 'Approve report' }).count()) fail('faculty sees Approve')
if (!(await faculty.page.getByRole('checkbox', { name: 'Course outline' }).isEnabled())) fail('faculty cannot tick the checklist')
step('faculty: can complete the checklist, cannot approve')
await faculty.page.goto(`${BASE}/course-files`)
await faculty.page.getByRole('listitem').filter({ hasText: CODE }).filter({ hasText: 'CS201' }).waitFor()
if (await faculty.page.getByRole('listitem').filter({ hasText: CODE }).filter({ hasText: 'CS101' }).count()) {
  fail('faculty sees a course they do not teach')
}
step('faculty: sees only the course they teach')
if (faculty.errors.length) fail(`faculty page errors: ${faculty.errors.join(' | ')}`)

if (state.evidence) {
  const removeCsrf = (await (await page.request.post(`${BASE}/api/v1/auth/csrf`)).json()).csrfToken
  const removed = await page.request.delete(`${BASE}/api/v1/evidence/${state.evidence}`, { headers: { 'x-csrf-token': removeCsrf } })
  if (![200, 204].includes(removed.status())) fail(`evidence delete ${removed.status()}`)
  state.evidence = null
}
await browser.close()
cleanup()
step(`check programme ${CODE} deleted`)
console.log('stack outcomes check passed')
