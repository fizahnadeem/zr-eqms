// Phase 10 stack check (ACD-1, academics), through the screens of a running stack (outbox notifier). A check
// programme (a copy of samples/outcomes/program.json under its own code) gets both sample marks files. Faculty,
// linked to CS101 as its instructor, read the curriculum without change buttons (phase 11 role scoping), add a
// question on their course and fill in their profile; the QA Director drafts and submits a version but may not
// approve it (separation of duties), three other QA Directors (Stack Approver One to Three) approve one step each,
// and the QA Director reviews and approves the question, writes a rubric, sees the early warnings computed from
// the marks (hand-checked against the sample: 5 of 6 students flagged), checks one student by ID and sets a
// workload limit. Faculty cannot see early warnings. Run from frontend/: node scripts/stack-academics-check.mjs.
// The check programme (with everything under it) and the faculty profile are deleted at the end.
import './localhost-dns.mjs'
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const SAMPLES = new URL('../../samples/outcomes/', import.meta.url)
const CODE = `CHK${Date.now().toString(36).toUpperCase()}`
const NAME = `Academics check ${CODE}`
const FACULTY = 'stack.faculty@example.edu'
const QA = 'stack.qa@example.edu'
// Curriculum chains need three approvers who are not the author, one step each (QA review). Synthetic accounts,
// added once with app.cli add-user as QA Directors (deploy/vm/README.md, "Stack check accounts").
const APPROVERS = [
  ['stack.approver1@example.edu', 'Stack Approver One'],
  ['stack.approver2@example.edu', 'Stack Approver Two'],
  ['stack.approver3@example.edu', 'Stack Approver Three'],
]
const QUESTION = `Check question ${CODE}: compare two sorting methods for nearly sorted data.`
const step = (m) => console.log('ok -', m)
const fail = (m) => {
  throw new Error(m)
}

const psql = (sql) => execSync(`docker compose exec -T db psql -U postgres -d eqms -Atqc "${sql}"`, { cwd: VM }).toString().trim()

function cleanup() {
  psql(`DELETE FROM programs WHERE code = '${CODE}'`)
  psql(`DELETE FROM faculty_profiles WHERE user_id = (SELECT id FROM users WHERE email = '${FACULTY}')`)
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
  // The unknown student ID is a deliberate 404; the browser logs it as a failed resource.
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('status of 404') && errors.push(m.text()))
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
      return { page, errors }
    }
  }
  fail(`no sign-in link for ${email}`)
}

async function openAcademics(page) {
  await page.goto(`${BASE}/academics`)
  // Faculty who teach in one programme see no picker, only its name (phase 11 role scoping).
  const picker = page.getByLabel('Programme', { exact: true })
  await picker.or(page.getByText(NAME, { exact: true })).first().waitFor()
  if (await picker.count()) await picker.selectOption({ label: NAME })
  await page.getByText('No curriculum versions for this programme yet.').or(page.getByRole('heading', { name: /^Version 2026/ })).waitFor()
}

for (const [email] of APPROVERS) {
  if (psql(`SELECT count(*) FROM users WHERE email = '${email}' AND role = 'qaDirector' AND status <> 'suspended'`) !== '1') {
    fail(`${email} is missing or not a QA Director: add the stack check accounts (deploy/vm/README.md)`)
  }
}

const browser = await chromium.launch()
const qa = await signIn(browser, QA)

// 0. The check programme and its marks, over the API as an administrator would; CS101 is taught by Stack Faculty.
const csrf = (await (await qa.page.request.post(`${BASE}/api/v1/auth/csrf`)).json()).csrfToken
const headers = { 'x-csrf-token': csrf }
const program = { ...JSON.parse(readFileSync(new URL('program.json', SAMPLES), 'utf8')), code: CODE, name: NAME }
const imported = await qa.page.request.post(`${BASE}/api/v1/programs`, { data: program, headers })
if (imported.status() !== 201) fail(`program import ${imported.status()}`)
const detail = await imported.json()
for (const [course, file] of [['CS101', 'marks-cs101.csv'], ['CS201', 'marks-cs201.csv']]) {
  const id = detail.courses.find((c) => c.code === course).id
  const csv = readFileSync(new URL(file, SAMPLES), 'utf8')
  const response = await qa.page.request.post(`${BASE}/api/v1/courses/${id}/marks`, { data: { csv }, headers })
  if (response.status() !== 201) fail(`marks ${course} ${response.status()}`)
}
psql(
  `UPDATE courses SET instructor = 'Stack Faculty', instructor_id = (SELECT id FROM users WHERE email = '${FACULTY}') ` +
    `WHERE code = 'CS101' AND program_id = '${detail.id}'`,
)
step(`programme ${CODE} imported with both marks files`)

// 1. Faculty: the curriculum read-only (programme-level, phase 11), a question on their course, their own profile.
const faculty = await signIn(browser, FACULTY)
const fp = faculty.page
await openAcademics(fp)
await fp.getByText('No curriculum versions for this programme yet.').waitFor()
if (await fp.getByRole('button', { name: 'New version' }).count()) fail('faculty can draft a curriculum version')
step('faculty read the curriculum without change buttons')

await fp.getByRole('tab', { name: 'Question bank' }).click()
await fp.getByRole('button', { name: 'Add question' }).click()
let dialog = fp.getByRole('dialog')
await dialog.getByLabel('Course', { exact: true }).selectOption({ label: 'CS101 · Programming Fundamentals (2025-26 Fall)' })
await dialog.getByLabel('Question', { exact: true }).fill(QUESTION)
await dialog.getByLabel('Bloom level').selectOption('analyze')
await dialog.getByLabel('Marks').fill('10')
await dialog.getByRole('button', { name: 'Save' }).click()
await fp.getByText('Question saved.').waitFor()
const row = fp.getByRole('row').filter({ hasText: QUESTION })
await row.getByText('Draft').waitFor()
if (await row.getByRole('button', { name: 'Mark reviewed' }).count()) fail('author can review their own question')
step('faculty added an Analyze question on CS101 · CLO1; they cannot review their own')

await fp.getByRole('tab', { name: 'Faculty' }).click()
await fp.getByRole('button', { name: 'Fill in my profile' }).click()
dialog = fp.getByRole('dialog')
await dialog.getByLabel('Academic rank').fill('Lecturer')
await dialog.getByLabel('Highest qualification').fill('MS Computer Science')
await dialog.getByLabel('Teaching hours per week').fill('14')
await dialog.getByRole('button', { name: 'Add output' }).click()
await dialog.getByLabel('Title of output 1').fill('Synthetic paper on sorting')
await dialog.getByRole('button', { name: 'Save' }).click()
await fp.getByText('Profile saved.').waitFor()
const mine = fp.getByRole('row').filter({ hasText: 'Stack Faculty' })
await mine.getByText(/CS101 \(2025-26 Fall\)/).waitFor()
await mine.getByText('Over limit').waitFor() // 14 of the default 12 hours
await fp.getByRole('tab', { name: 'Early warnings' }).click()
await fp.getByText('Early warnings are for QA Directors, Deans and Programme Coordinators.').waitFor()
step('faculty profile saved, linked to CS101 by instructor account, 14 of 12 h over limit; no early warnings for faculty')

// 2. QA Director: drafts, submits and approves the version step by step, reviews and approves the question, writes a rubric.
const page = qa.page
await openAcademics(page)
await page.getByRole('button', { name: 'New version' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Version name').fill('2026')
await dialog.getByLabel('In force from').fill('2026-09-01')
await dialog.getByLabel('What changes in this version').fill('Adds a capstone project.')
if ((await dialog.getByLabel('Step 3', { exact: true }).inputValue()) !== 'Academic council') fail('default steps missing')
await dialog.getByRole('button', { name: 'Save' }).click()
await page.getByText('Version 2026 saved.').waitFor()
// A second tab opened while the version is still a draft goes stale once the first tab submits it.
const stale = await page.context().newPage()
await openAcademics(stale)
const staleCard = stale.getByRole('article').filter({ has: stale.getByRole('heading', { name: /^Version 2026/ }) })
await staleCard.getByRole('button', { name: 'Submit for approval' }).waitFor()
await page.getByRole('button', { name: 'Submit for approval' }).click()
await page.getByText('Version 2026 submitted.').waitFor()
step('QA Director drafted version 2026 with the default three steps and submitted it')
await staleCard.getByRole('button', { name: 'Submit for approval' }).click()
await stale.getByText('Someone else changed version 2026 a moment ago. The page now shows its latest state.').waitFor()
await staleCard.getByRole('button', { name: 'Approve: Department board' }).waitFor()
if (await staleCard.getByRole('button', { name: 'Submit for approval' }).count()) fail('stale tab still offers Submit for approval')
await stale.close()
// The second tab took a fresh CSRF token; reload the first so its next write carries a current one (the client would
// otherwise refresh it after one refused attempt, which the browser logs as a console error).
await openAcademics(page)
step('a stale second tab submitting again is told someone else changed it and shows the submitted version')
// Separation of duties (QA review): the author never approves a step, and one person approves one step only.
// Checked over the API: a refused click would log a 409 in the browser console, which this check counts as an error.
async function approveStep(who) {
  const token = (await (await who.page.request.post(`${BASE}/api/v1/auth/csrf`)).json()).csrfToken
  const listed = await (await who.page.request.get(`${BASE}/api/v1/programs/${detail.id}/curriculum`)).json()
  const id = listed.find((v) => v.version === '2026').id
  return who.page.request.post(`${BASE}/api/v1/curriculum/${id}/approve-step`, { data: {}, headers: { 'x-csrf-token': token } })
}
const own = await approveStep(qa)
if (own.status() !== 409 || (await own.json()).error !== 'own_curriculum') fail(`author approved a step: ${own.status()}`)
step('the author cannot approve a step of their own version (409 own_curriculum)')
const approvers = []
const steps = ['Department board', 'Faculty board', 'Academic council']
for (const [index, [email]] of APPROVERS.entries()) {
  const approver = await signIn(browser, email)
  approvers.push(approver)
  await openAcademics(approver.page)
  await approver.page.getByRole('button', { name: `Approve: ${steps[index]}` }).click()
  await approver.page.getByText(index < 2 ? `${steps[index]} approved.` : 'Version 2026 approved.').waitFor()
  if (index === 0) {
    const again = await approveStep(approver)
    if (again.status() !== 409 || (await again.json()).error !== 'already_decided') fail(`one person approved two steps: ${again.status()}`)
    step('the first approver cannot approve the next step as well (409 already_decided)')
  }
}
const last = approvers.at(-1).page
const version = last.getByRole('article').filter({ has: last.getByRole('heading', { name: /^Version 2026/ }) })
await version.getByText('In force', { exact: true }).waitFor()
for (const [, name] of APPROVERS) {
  if ((await version.getByText(new RegExp(`^Approved by ${name} on`)).count()) !== 1) fail(`no step names ${name}`)
}
if (await version.getByText(/^Approved by Stack QA on/).count()) fail('a step names the author as its approver')
await Promise.all(approvers.map((a) => a.page.context().close()))
await openAcademics(page)
step('three different QA Directors approved one step each, in order; version 2026 is approved and in force')

await page.getByRole('tab', { name: 'Question bank' }).click()
const qrow = page.getByRole('row').filter({ hasText: QUESTION })
await qrow.getByRole('button', { name: 'Mark reviewed' }).click()
await page.getByText('Question marked reviewed.').waitFor()
await qrow.getByRole('button', { name: 'Approve' }).click()
await page.getByText('Question approved.').waitFor()
await qrow.getByText('Approved', { exact: true }).waitFor()
step('question reviewed and approved by someone other than its author')

await page.getByRole('tab', { name: 'Rubrics' }).click()
await page.getByRole('button', { name: 'New rubric' }).click()
dialog = page.getByRole('dialog')
await dialog.getByLabel('Course', { exact: true }).selectOption({ label: 'CS201 · Software Engineering (2025-26 Spring)' })
await dialog.getByLabel('Rubric title').fill('Project report')
await dialog.getByLabel('Criterion 1', { exact: true }).fill('Design')
await dialog.getByLabel('Weight of criterion 1 (percent)').fill('60')
await dialog.getByLabel('CLO for criterion 1').selectOption({ label: 'CLO2' })
await dialog.getByRole('button', { name: 'Add criterion' }).click()
await dialog.getByLabel('Criterion 2', { exact: true }).fill('Writing')
await dialog.getByLabel('Weight of criterion 2 (percent)').fill('30')
await dialog.getByRole('button', { name: 'Save' }).click()
await dialog.getByText('Weights must be whole numbers that add up to 100.').waitFor()
await dialog.getByLabel('Weight of criterion 2 (percent)').fill('40')
await dialog.getByRole('button', { name: 'Save' }).click()
await page.getByText('Rubric saved.').waitFor()
await page.getByRole('heading', { name: 'Project report' }).waitFor()
step('rubric refused at 90%, saved at 100% with Design tied to CLO2')

// 3. Early warnings: the sample's hand-checked result, a lookup by ID, and the workload limit.
await page.getByRole('tab', { name: 'Early warnings' }).click()
await page.getByText('5 of 6 students are flagged. Pass mark: 50%.').waitFor()
const shown = await page.getByRole('tabpanel').locator('tbody th').allInnerTexts()
if (shown.length !== 5 || !shown.every((code) => /^S-[0-9A-F]{8}$/.test(code))) fail(`codes: ${shown}`)
const levels = await page.getByRole('tabpanel').locator('tbody tr td:nth-child(2)').allInnerTexts()
if (levels.join() !== 'Medium,Medium,Low,Low,Low') fail(`levels: ${levels}`)
await page.getByLabel('Student ID').fill('s03')
await page.getByRole('button', { name: 'Check' }).click()
await page.getByText(/^This student is S-[0-9A-F]{8}\.$/).waitFor()
await page.getByRole('status').getByText('Average fell 10 points or more since last term').waitFor()
if ((await page.getByLabel('Student ID').inputValue()) !== '') fail('the student ID stayed on screen')
await page.getByLabel('Student ID').fill('S99')
await page.getByRole('button', { name: 'Check' }).click()
await page.getByText('No marks for this student ID in this programme.').waitFor()
step('early warnings: 5 of 6 flagged (2 medium, 3 low) by code only; S03 found by ID with falling marks')

await page.getByRole('tab', { name: 'Faculty' }).click()
await page.getByRole('row').filter({ hasText: 'Stack Faculty' }).getByRole('button', { name: /^Set limit/ }).click()
await page.getByRole('dialog').getByLabel('Teaching hours per week').fill('16')
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
await page.getByText('Workload limit saved.').waitFor()
await page.getByRole('row').filter({ hasText: 'Stack Faculty' }).getByText('Within limit').waitFor()
step('QA Director raised the workload limit to 16 h; the profile is within limit')

// 3b. LMS signals (phase 11, slice 10). Moodle is not connected in the local stack (a real Moodle cannot be reached
// here), so the admin tab says so and refuses a non-https address; attendance comes in from the course's Moodle tab,
// all or nothing, and S01 (not flagged from marks) is flagged for attendance below 75%.
const errorsBefore3b = qa.errors.length
await page.goto(`${BASE}/admin`)
await page.getByRole('tab', { name: 'Moodle' }).click()
await page.getByText('Moodle is not connected.').waitFor()
await page.getByLabel('Moodle address').fill('http://lms.example.edu')
await page.getByLabel('Web service token').fill('not-a-real-token')
await page.getByRole('button', { name: 'Check and save' }).click()
await page.getByRole('alert').getByText('Enter the https address of your Moodle site', { exact: false }).waitFor()
await page.goto(`${BASE}/outcomes`)
const outcomesPicker = page.getByLabel('Program', { exact: true })
if (await outcomesPicker.count()) await outcomesPicker.selectOption({ label: NAME })
await page.getByRole('tab', { name: 'Moodle' }).click()
await page.getByText('Moodle is not connected. You can still import', { exact: false }).waitFor()
await page.getByLabel('Course', { exact: true }).selectOption({ label: 'CS101 · 2025-26 Fall' })
const attendanceFile = (body) => ({ name: 'attendance.csv', mimeType: 'text/csv', buffer: Buffer.from(body) })
await page.getByLabel('Attendance CSV').setInputFiles(attendanceFile('student_id,sessions,attended\nS01,10,12\n'))
await page.getByRole('button', { name: 'Import attendance' }).click()
await page.getByText('Row 2: counts are wrong').waitFor()
await page.getByLabel('Attendance CSV').setInputFiles(attendanceFile('student_id,sessions,attended\nS01,20,10\nS02,20,19\n'))
await page.getByRole('button', { name: 'Import attendance' }).click()
await page.getByText('Attendance imported for 2 students.').waitFor()
await openAcademics(page)
await page.getByRole('tab', { name: 'Early warnings' }).click()
await page.getByText('6 of 6 students are flagged. Pass mark: 50%.').waitFor()
await page.getByLabel('Student ID').fill('S01')
await page.getByRole('button', { name: 'Check' }).click()
await page.getByRole('status').getByText('Attendance below 75% in a course').waitFor()
if (psql(`SELECT count(*) FROM audit_log WHERE action = 'attendanceImported' AND created_at > now() - interval '15 minutes'`) === '0') {
  fail('attendance import not audited')
}
// The two refusals above (http address, bad attendance row) are expected 422 responses, not page errors.
const expected422 = qa.errors.splice(errorsBefore3b).filter((e) => !e.includes('status of 422'))
qa.errors.push(...expected422)
step('Moodle tab refuses http; attendance refused then imported (audited); S01 flagged for attendance below 75%')

// 4. The audit log names what happened (no question text).
const audit = psql(
  "SELECT string_agg(DISTINCT action, ',' ORDER BY action) FROM audit_log WHERE created_at > now() - interval '15 minutes' " +
    "AND action IN ('curriculumCreated','curriculumSubmitted','curriculumStepApproved','curriculumApproved','questionAdded'," +
    "'questionReviewed','questionApproved','rubricSaved','facultyProfileUpdated','workloadLimitChanged')",
)
if (audit.split(',').length !== 10) fail(`audit: ${audit}`)
if (psql(`SELECT count(*) FROM audit_log WHERE details::text LIKE '%${CODE}: compare%'`) !== '0') fail('question text in the audit log')
step('audit log records all ten academics actions, without the question text')

const errors = [...qa.errors, ...faculty.errors, ...approvers.flatMap((a) => a.errors)]
if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
await browser.close()
cleanup()
step('cleaned up')
