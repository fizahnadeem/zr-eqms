// Phase 8 stack check (exit test: "Closing-the-loop works end to end"), through the screens of a running stack
// (outbox notifier). A check KPI misses its target; a finding is raised from it, given a root cause and a corrective
// action; the action is refused as done without real evidence, then done with an uploaded evidence record;
// closing is refused until a new KPI value meets the target; then the QA Director verifies and closes, and the
// finding's history and the audit log show every step. Also: a survey built in three languages, opened, answered
// anonymously in Urdu through its public link, analysed and closed; a self-study section saved with a citation
// and approved; the dashboard's KPI and open-loop cards; faculty cannot close or reopen. Phase 11: the mock reviewer's
// questions for the framework, and a risk scored, filtered on the heatmap, linked to the finding and audited.
// Run from frontend/: node scripts/stack-loop-check.mjs. Everything it creates is deleted at the end.
import './localhost-dns.mjs'
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const SAMPLES = new URL('../../samples/evidence/', import.meta.url)
const RUN = Date.now().toString(36).toUpperCase()
const KPI_CODE = `CHK-${RUN}`
const KPI_NAME = `Loop check ${RUN}`
const SURVEY = `Loop check survey ${RUN}`
const ACTION = `Weekly tutoring for ${RUN}`
const RISK = `Loop check risk ${RUN}`
const step = (m) => console.log('ok -', m)
const fail = (m) => {
  throw new Error(m)
}
const state = { evidence: null, criterion: null, cleanEvidence: null }

const psql = (sql) => execSync(`docker compose exec -T db psql -U postgres -d eqms -Atqc "${sql}"`, { cwd: VM }).toString().trim()

function cleanup() {
  psql(
    `DELETE FROM findings WHERE kpi_id IN (SELECT id FROM kpis WHERE code = '${KPI_CODE}')` +
      ` OR survey_id IN (SELECT id FROM surveys WHERE title->>'en' = '${SURVEY}');` +
      ` DELETE FROM kpis WHERE code = '${KPI_CODE}';` +
      ` DELETE FROM surveys WHERE title->>'en' = '${SURVEY}';` +
      ` DELETE FROM risks WHERE title = '${RISK}';` +
      (state.criterion ? ` DELETE FROM self_study_sections WHERE criterion_id = '${state.criterion}';` : ''),
  )
}

process.on('uncaughtException', async (e) => {
  console.error('FAIL -', String(e?.message ?? e).replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>'))
  try {
    await state.cleanEvidence?.()
  } catch {}
  cleanup()
  process.exit(1)
})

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
  // Refusals the check provokes on purpose (403, 404, 409, 422) are logged by the browser as failed resources.
  page.on('console', (m) => m.type() === 'error' && !/status of (403|404|409|422)/.test(m.text()) && errors.push(m.text()))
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

// API calls from a signed-in page: same cookie, a current CSRF token each time.
async function api(page, method, path, options = {}) {
  const csrf = (await (await page.request.post(`${BASE}/api/v1/auth/csrf`)).json()).csrfToken
  return page.request.fetch(`${BASE}/api/v1${path}`, { method, headers: { 'x-csrf-token': csrf }, ...options })
}

async function recordValue(page, period, value) {
  await page.goto(`${BASE}/kpis`)
  await page.getByRole('tab', { name: 'Targets and trends' }).click()
  await page.getByLabel('Indicator').selectOption({ label: `${KPI_CODE} · ${KPI_NAME}` })
  await page.getByRole('combobox', { name: 'Period' }).fill(period)
  await page.getByRole('spinbutton', { name: 'Value' }).fill(String(value))
  await page.getByRole('button', { name: 'Record value' }).click()
  await page.getByText('Value recorded.').first().waitFor()
  await page.getByRole('row').filter({ hasText: period }).waitFor()
}

const browser = await chromium.launch()
const qa = await signIn(browser, 'stack.qa@example.edu')
const { page } = qa
step('signed in as QA Director')

// Evidence the corrective action will cite, uploaded as an editor would.
const uploaded = await api(page, 'POST', '/evidence', {
  multipart: {
    file: { name: 'en-policy.pdf', mimeType: 'application/pdf', buffer: readFileSync(new URL('en-policy.pdf', SAMPLES)) },
    title: `Loop check evidence ${RUN}`,
    type: 'policy',
    program: 'BS Computer Science',
    owner: 'QA Office',
  },
})
if (uploaded.status() !== 201) fail(`evidence upload ${uploaded.status()}`)
state.evidence = (await uploaded.json()).id
state.cleanEvidence = async () => {
  const removed = await api(page, 'DELETE', `/evidence/${state.evidence}`)
  if (![200, 204].includes(removed.status())) fail(`evidence delete ${removed.status()}`)
}
step(`evidence ${state.evidence} uploaded`)

// 1. A KPI and a value below its target.
await page.goto(`${BASE}/kpis`)
await page.getByRole('button', { name: 'Add KPI' }).click()
const kpiDialog = page.getByRole('dialog')
await kpiDialog.getByLabel('Code').fill(KPI_CODE)
await kpiDialog.getByLabel('Name').fill(KPI_NAME)
await kpiDialog.getByLabel('Category').selectOption('teaching')
await kpiDialog.getByLabel('Unit').selectOption('percent')
await kpiDialog.getByLabel('Better when').selectOption('higher')
await kpiDialog.getByLabel('Target').fill('80')
await kpiDialog.getByLabel('Frequency').selectOption('termly')
await kpiDialog.getByLabel('Owner').selectOption({ label: 'QA Director' })
await kpiDialog.getByRole('button', { name: 'Add KPI' }).click()
await page.getByText(`${KPI_CODE} added.`).first().waitFor()
step(`KPI ${KPI_CODE} added, target 80%, higher is better`)

await recordValue(page, '2025-26 Fall', 70)
await page.getByText('Below target').first().waitFor()
step('2025-26 Fall: 70% recorded, below target')

// 2. Raise a finding from the KPI.
await page.getByRole('button', { name: 'Raise a finding' }).click()
const raise = page.getByRole('dialog')
const statement = await raise.getByLabel('What was found').inputValue()
if (!statement.includes('70%') || !statement.includes('80%')) fail(`suggested statement: ${statement}`)
await raise.getByLabel('Severity').selectOption('major')
await raise.getByRole('button', { name: 'Raise finding' }).click()
await page.waitForURL(/\/audits\?finding=/)
const findingId = new URL(page.url()).searchParams.get('finding')
await page.getByText(/^Finding F-\d+ raised\.$/).first().waitFor()
step('finding raised from the KPI, with the missed target as its statement')

// 3. Root cause and a corrective action.
await page.getByLabel('Root cause').fill('First-year tutorials were cancelled for half the term.')
await page.getByRole('button', { name: 'Save root cause' }).click()
await page.getByText('Root cause saved.').first().waitFor()
await page.getByLabel('Action', { exact: true }).fill(ACTION)
const owner = page.getByLabel('Owner', { exact: true })
await owner.locator('option', { hasText: 'Stack QA' }).first().waitFor({ state: 'attached' })
await owner.selectOption({ label: 'Stack QA' })
await page.getByLabel('Due date').fill(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10))
await page.getByRole('button', { name: 'Add action' }).click()
await page.getByText('Action added.').first().waitFor()
step('root cause recorded; corrective action planned with owner and due date')

// 4. Done needs evidence that exists.
const row = page.getByRole('listitem', { name: ACTION })
await row.getByLabel('Status').selectOption('done')
await row.getByRole('button', { name: 'Save' }).click()
await row.getByText('An action is done only with evidence').waitFor()
await row.getByLabel('Evidence').fill('EV-999999')
await row.getByRole('button', { name: 'Save' }).click()
await row.getByText('No evidence record EV-999999.').waitFor()
await row.getByLabel('Evidence').fill(state.evidence)
await row.getByLabel('Note').fill('Tutorial attendance sheets attached.')
await row.getByRole('button', { name: 'Save' }).click()
await page.getByText('Action updated.').first().waitFor()
await page.getByText(/Done by Stack QA/).waitFor()
step(`action refused as done without evidence and with unknown evidence; done with ${state.evidence}`)

// 5. Closing is refused until the KPI shows the fix worked.
await page.getByText('Record a new KPI value that meets the target').waitFor()
if (await page.getByRole('button', { name: 'Verify and close' }).isEnabled()) fail('close enabled before effectiveness shown')
const early = await api(page, 'POST', `/findings/${findingId}/close`, { data: { note: 'Too early' } })
if (early.status() !== 409 || (await early.json()).error !== 'effectiveness_not_shown') fail(`early close: ${early.status()}`)
step('close refused before a new on-target value (409 effectiveness_not_shown)')

await recordValue(page, '2026-27 Spring', 85)
step('2026-27 Spring: 85% recorded, on target')

// 6. Verify and close.
await page.goto(`${BASE}/audits?finding=${findingId}`)
await page.getByText('The KPI was measured again and meets its target.').waitFor()
await page.getByLabel('Verification note').fill('Retention back above target after tutoring.')
await page.getByRole('button', { name: 'Verify and close' }).click()
await page.getByText('Finding closed.').first().waitFor()
await page.getByText('Verified and closed', { exact: true }).first().waitFor()
const timeline = (await page.getByTestId('finding-timeline').locator(':scope > li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))
const expected = [/Raised from KPI: /, /Root cause recorded/, new RegExp(`Action planned: ${ACTION}`), new RegExp(`${ACTION}: Done Evidence ${state.evidence}`), /KPI measured: 85 in 2026-27 Spring, meets the target of 80/, /Verified and closed/]
if (timeline.length !== expected.length || !expected.every((re, i) => re.test(timeline[i]))) fail(`timeline:\n${timeline.join('\n')}`)
step('closed; the history shows raised, root cause, action planned, done with evidence, KPI met, closed')

// Phase 11, slice 5: edit, retire and restore the KPI (Administer right); a retired KPI takes no values.
await page.goto(`${BASE}/kpis`)
await page.getByRole('button', { name: `Edit ${KPI_NAME}` }).click()
const editDialog = page.getByRole('dialog')
if (!(await editDialog.getByLabel('Code').isDisabled()) || !(await editDialog.getByLabel('Unit').isDisabled())) fail('code and unit editable')
await editDialog.getByLabel('Target').fill('82')
await editDialog.getByRole('button', { name: 'Save changes' }).click()
await page.getByText(`${KPI_CODE} saved.`).first().waitFor()
await page.getByRole('button', { name: `Retire ${KPI_NAME}` }).click()
await page.getByText(new RegExp(`${KPI_CODE} retired\\.`)).first().waitFor()
if (await page.getByRole('button', { name: `Edit ${KPI_NAME}` }).count()) fail('retired KPI still listed')
const kpiId = (await (await api(page, 'GET', '/kpis?includeRetired=true')).json()).find((k) => k.code === KPI_CODE)?.id
const refused = await api(page, 'POST', `/kpis/${kpiId}/values`, { data: { period: '2027 Fall', value: 90, note: '' } })
if (refused.status() !== 409) fail(`value on a retired KPI: ${refused.status()}`)
await page.getByLabel('Show retired KPIs').check()
await page.getByRole('button', { name: `Restore ${KPI_NAME}` }).click()
await page.getByText(`${KPI_CODE} restored.`).first().waitFor()
step('KPI target edited to 82 (code and unit fixed); retired (values refused, 409) and restored')

// 7. The dashboard and the audit log.
await page.goto(`${BASE}/dashboard`)
await page.getByTestId('my-kpis').getByText(KPI_NAME).waitFor()
await page.getByTestId('open-loop').waitFor()
step('dashboard: My KPIs lists the check KPI; open findings and actions card shown')
await page.goto(`${BASE}/admin`)
await page.getByRole('tab', { name: 'Audit log' }).click()
for (const action of ['Added KPI', 'Recorded KPI value', 'Raised finding', 'Updated finding', 'Planned corrective action', 'Completed action', 'Verified and closed finding', 'Changed a KPI', 'Retired a KPI', 'Restored a KPI']) {
  await page.getByRole('row').filter({ hasText: action }).first().waitFor()
}
step('audit log: KPI, value, finding raised and updated, action planned and completed, finding closed')

// 8. A survey in three languages, answered anonymously in Urdu.
await page.goto(`${BASE}/surveys`)
await page.getByRole('button', { name: 'New survey' }).click()
await page.getByLabel('Title (English)').fill(SURVEY)
await page.getByLabel('Title (Arabic)').fill(`استبيان الفحص ${RUN}`)
await page.getByLabel('Title (Urdu)').fill(`جانچ سروے ${RUN}`)
const q1 = page.getByRole('listitem', { name: 'Question 1' })
await q1.getByLabel('Question (English)').fill('How satisfied are you with tutoring?')
await q1.getByLabel('Question (Urdu)').fill('آپ ٹیوشن سے کتنے مطمئن ہیں؟')
await page.getByRole('button', { name: 'Add question' }).click()
const q2 = page.getByRole('listitem', { name: 'Question 2' })
await q2.getByLabel('Answer type').selectOption('single')
await q2.getByLabel('Question (English)').fill('Would you recommend it?')
await q2.getByLabel('Question (Urdu)').fill('کیا آپ اس کی سفارش کریں گے؟')
await q2.getByLabel('Options, one per line').fill('Yes | نعم | ہاں\nNo | لا | نہیں')
await page.getByRole('button', { name: 'Create survey' }).click()
await page.getByRole('heading', { name: SURVEY }).waitFor()
await page.getByRole('tab', { name: 'Share' }).click()
await page.getByRole('button', { name: 'Open survey' }).click()
await page.getByText('Survey is open.').first().waitFor()
const link = await page.getByLabel('Survey link').inputValue()
step('survey created in English, Arabic and Urdu, and opened')

const respondent = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 360, height: 760 } })
const answer = await respondent.newPage()
await answer.goto(link)
await answer.getByRole('button', { name: 'اردو' }).click()
await answer.getByText('آپ ٹیوشن سے کتنے مطمئن ہیں؟').waitFor()
if ((await answer.locator('main').getAttribute('dir')) !== 'rtl') fail('Urdu response form not right-to-left')
await answer.locator('label').filter({ has: answer.locator('input[name="q1"][value="4"]') }).click()
await answer.getByLabel('ہاں').check()
await answer.getByRole('button', { name: 'جواب جمع کریں' }).click()
await answer.getByText('شکریہ').waitFor()
if (await answer.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('response form overflows at 360px')
step('answered anonymously in Urdu on a 360px screen, right-to-left')

await page.reload()
await page.getByRole('button', { name: new RegExp(SURVEY) }).click()
await page.getByRole('tab', { name: 'Results' }).click()
await page.getByText('Mean rating 4.0 out of 5').waitFor({ timeout: 8000 }).catch(async () => fail('results panel: ' + (await page.getByRole('tabpanel').innerText()).replace(/\s+/g, ' ')))
await page.getByText('Urdu 1').waitFor()
await page.getByRole('tab', { name: 'Share' }).click()
await page.getByRole('button', { name: 'Close survey' }).click()
await page.getByText('Survey is closed.').first().waitFor()
await answer.goto(link)
await answer.getByRole('status').waitFor()
if (await answer.getByRole('button', { name: 'Submit response' }).count()) fail('closed survey still takes answers')
const stored = psql(`SELECT language || ' ' || jsonb_object_keys(to_jsonb(r)) FROM survey_responses r JOIN surveys s ON s.id = r.survey_id WHERE s.title->>'en' = '${SURVEY}' ORDER BY 1`)
if (stored.split('\n').map((l) => l.split(' ')[1]).sort().join(',') !== 'answers,id,language,submitted_at,survey_id,university_id') fail(`response columns: ${stored}`)
await respondent.close()
step('results: mean 4.0, one Urdu response; closed survey shows closed; responses store no respondent details')

// 9. Self-study: a cited section, saved and approved.
const [frameworkId, criterionId, criterionCode] = psql(
  // Only frameworks the Super Admin switched on for this university are visible to it (REG-1).
  "SELECT c.framework_id || '|' || c.id || '|' || c.code FROM criteria c JOIN frameworks f ON f.id = c.framework_id JOIN universities u ON u.id = f.university_id LEFT JOIN self_study_sections s ON s.criterion_id = c.id WHERE s.id IS NULL AND f.active AND c.active AND u.slug = 'demo' ORDER BY c.code LIMIT 1",
).split('|')
state.criterion = criterionId
await page.goto(`${BASE}/accreditation/${frameworkId}`)
await page.getByRole('tab', { name: 'Self-study' }).click()
await page.getByRole('button', { name: new RegExp(criterionCode) }).click()
const narrative = page.getByLabel('Narrative')
await narrative.fill(`The policy is approved and published (${state.evidence}); the minutes record it (EV-999998).`)
await page.getByRole('button', { name: 'Save draft' }).click()
await page.getByText('Draft saved').first().waitFor()
await page.getByText('not found', { exact: true }).waitFor({ timeout: 8000 }).catch(async () => fail('self-study: ' + (await page.getByRole('tabpanel').innerText()).replace(/\s+/g, ' ').slice(0, 1500)))
if (await page.getByRole('button', { name: 'Approve section' }).isEnabled()) fail('approve enabled with a missing citation')
await narrative.fill(`The policy is approved and published (${state.evidence}).`)
await page.getByRole('button', { name: 'Save draft' }).click()
await page.getByText(/Saved by Stack QA/).waitFor()
await page.getByRole('button', { name: 'Approve section' }).click()
await page.getByText(/Approved by Stack QA on/).waitFor()
step(`self-study ${criterionCode}: a missing citation blocks approval; cited section saved and approved`)

// 9a. Mock reviewer (ACC-4): questions from the framework's actual weaknesses; the approved, cited section asks none.
await page.getByRole('tab', { name: 'Mock review' }).click()
await page.getByRole('button', { name: 'Run mock review' }).click()
await page.getByText(/criteria checked/).waitFor()
const review = await (await api(page, 'GET', `/frameworks/${frameworkId}/mock-review`)).json()
if (review.major + review.minor + review.observation < review.findings.length) fail(`mock review counts: ${JSON.stringify(review).slice(0, 300)}`)
const reviewed = review.findings.find((f) => f.criterionId === criterionId)
const narrativeRules = (reviewed?.questions ?? []).map((q) => q.rule).filter((r) => r.startsWith('narrative') || r === 'noNarrative')
if (narrativeRules.length) fail(`mock review still asks about the approved section: ${narrativeRules}`)
if (review.ready !== (review.major === 0)) fail('mock review: ready must mean no major finding')
if (review.findings.length && !(await page.getByRole('region', { name: 'Findings' }).getByRole('listitem').count())) fail('mock review findings not shown')
step(`mock review: ${review.major} major, ${review.minor} minor, ${review.observation} observations; nothing asked about ${criterionCode}'s approved section`)
if (qa.errors.length) fail(`page errors: ${qa.errors.join(' | ')}`)

// 9b. Risk register (RSK-1): add, score, heatmap filter, link the loop's finding, change status.
await page.goto(`${BASE}/audits`)
await page.getByRole('tab', { name: 'Risks' }).click()
// The check deletes its risk afterwards, so its code comes round again: read only this run's audit rows.
const riskSince = psql('SELECT now()')
await page.getByRole('button', { name: 'Add risk' }).click()
const riskDialog = page.getByRole('dialog')
await riskDialog.getByLabel('Risk', { exact: true }).fill(RISK)
await riskDialog.getByLabel('Category').selectOption('compliance')
await riskDialog.getByLabel('Likelihood').selectOption('4')
await riskDialog.getByLabel('Impact').selectOption('4')
await riskDialog.getByText('Score 16: Critical').waitFor()
const riskOwner = riskDialog.getByLabel('Owner', { exact: true })
await riskOwner.locator('option', { hasText: 'Stack QA' }).first().waitFor({ state: 'attached' })
await riskOwner.selectOption({ label: (await riskOwner.locator('option', { hasText: 'Stack QA' }).first().innerText()).trim() })
await riskDialog.getByLabel('Mitigation plan').fill('Monthly accreditation readiness review.')
await riskDialog.getByRole('button', { name: 'Save risk' }).click()
await page.getByText(/R-\d{3} added\./).waitFor()
const riskCode = (await page.getByText(/R-\d{3} added\./).first().innerText()).match(/R-\d{3}/)[0]
const card = page.getByRole('listitem').filter({ hasText: RISK })
await card.getByText('Critical · Score 16').waitFor()
await page.getByRole('button', { name: /^Likelihood 4, impact 4: Critical, \d+ risks$/ }).click()
await page.getByText('Showing likelihood 4, impact 4').waitFor()
await card.waitFor()
await page.getByRole('button', { name: /^Likelihood 1, impact 1: Low/ }).click()
if (await page.getByRole('listitem').filter({ hasText: RISK }).count()) fail('heatmap filter kept a risk from another cell')
await page.getByRole('button', { name: 'Show all risks' }).click()
await card.getByLabel('Link a finding').selectOption(findingId)
await card.getByRole('button', { name: 'Link', exact: true }).click()
await card.getByRole('button', { name: /^Unlink F-/ }).waitFor()
await card.getByRole('button', { name: `Edit ${riskCode}` }).click()
await page.getByRole('dialog').getByLabel('Status').selectOption('mitigating')
await page.getByRole('dialog').getByRole('button', { name: 'Save risk' }).click()
await card.getByText('Mitigating', { exact: true }).waitFor()
const riskActions = psql(`SELECT string_agg(action, ',' ORDER BY created_at) FROM audit_log WHERE target_type = 'risk' AND created_at >= '${riskSince}' AND target_id = (SELECT code FROM risks WHERE title = '${RISK}')`)
if (riskActions !== 'riskAdded,riskFindingLinked,riskUpdated') fail(`risk audit trail: ${riskActions}`)
const riskLogged = psql(`SELECT count(*) FROM audit_log WHERE target_type = 'risk' AND details::text LIKE '%${RISK}%'`)
if (riskLogged !== '0') fail('a risk title reached the audit log')
step(`risk ${riskCode}: 4 x 4 = 16 critical, owner Stack QA, heatmap filter, finding linked, status mitigating; audited without its title`)
if (qa.errors.length) fail(`page errors: ${qa.errors.join(' | ')}`)

// 10. Faculty see the closed loop but cannot close or reopen.
const faculty = await signIn(browser, 'stack.faculty@example.edu')
await faculty.page.goto(`${BASE}/audits?finding=${findingId}`)
await faculty.page.getByText('A QA Director or Dean verifies and closes findings.').waitFor()
if (await faculty.page.getByRole('button', { name: 'Reopen finding' }).count()) fail('faculty sees Reopen')
const reopen = await api(faculty.page, 'POST', `/findings/${findingId}/reopen`, { data: { note: 'No' } })
if (reopen.status() !== 403) fail(`faculty reopen: ${reopen.status()}`)
step('faculty: see the closed finding and its history; reopen refused (403)')
if (faculty.errors.length) fail(`faculty page errors: ${faculty.errors.join(' | ')}`)

await state.cleanEvidence()
await browser.close()
cleanup()
step(`check KPI, finding, survey, section, risk and evidence ${state.evidence} deleted`)
console.log('stack loop check passed')
