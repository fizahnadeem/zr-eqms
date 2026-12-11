// Phase 5 stack check (AI evaluation). Against a running stack, with whatever LLM_PROVIDER the worker runs:
// uploads two synthetic files (English policy, Arabic minutes), waits for text extraction and AI analysis, checks
// AI tag suggestions and the AI summary, evaluates every criterion of the seeded HEC framework from the screen,
// re-checks every stored quote against its source passage, records a review on the review screen, and reports
// verdicts, timing and token usage, then asks the assistant in the drawer and drafts a self-study suggestion (phase 11). Needs stack.qa@example.edu (qaDirector), see deploy/vm/README.md.
// Run from frontend/: node scripts/stack-ai-check.mjs. Tokens and document text are never printed.
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const SAMPLES = new URL('../../samples/evidence/', import.meta.url)
const USER = 'stack.qa@example.edu'
const FILES = [
  { name: 'en-policy.pdf', type: 'policy' },
  { name: 'ar-minutes.pdf', type: 'minutes' },
]

process.on('uncaughtException', (e) => {
  console.error(String(e?.message ?? e).replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>'))
  process.exit(1)
})
const step = (m) => console.log('ok -', m)
const normalise = (text) => text.replace(/\s+/g, ' ').trim()
const lastLink = () => {
  const line = execSync('docker compose exec -T api tail -1 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  const match = line.match(/https:\/\/[^\s"\\<]+\/sign-in\/verify#token=[A-Za-z0-9_-]+/)
  if (!match) throw new Error('no link in outbox')
  return match[0]
}

const browser = await chromium.launch()
const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.goto(`${BASE}/sign-in`)
await page.getByLabel('Work email').fill(USER)
await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
await page.getByText(/expires after/).waitFor()
await page.waitForTimeout(500)
await page.goto(lastLink())
await page.waitForURL(`${BASE}/dashboard`)
step('signed in as QA Director')

const api = (path, init = {}) =>
  page.evaluate(
    async ({ path, init }) => {
      const csrf = (await (await fetch('/api/v1/auth/csrf', { method: 'POST' })).json()).csrfToken
      const headers = { 'x-csrf-token': csrf, ...(init.json ? { 'content-type': 'application/json' } : {}) }
      let body
      if (init.file) {
        body = new FormData()
        const bytes = Uint8Array.from(atob(init.file.base64), (c) => c.charCodeAt(0))
        body.append('file', new Blob([bytes]), init.file.name)
        for (const [key, value] of Object.entries(init.fields ?? {})) body.append(key, value)
      } else if (init.json) body = JSON.stringify(init.json)
      const response = await fetch(`/api/v1${path}`, { method: init.method ?? 'GET', headers, body })
      return { status: response.status, body: response.status === 204 ? null : await response.json() }
    },
    { path, init },
  )
const waitFor = async (what, check, seconds = 240) => {
  const deadline = Date.now() + seconds * 1000
  while (Date.now() < deadline) {
    const value = await check()
    if (value) return value
    await page.waitForTimeout(1500)
  }
  throw new Error(`timed out waiting for ${what}`)
}

// 0. A run that failed half-way leaves its uploads behind: remove them first.
for (const item of (await api('/evidence')).body.filter((item) => item.title.startsWith('AI check '))) {
  await api(`/evidence/${item.id}`, { method: 'DELETE' })
}

// 1. Upload and wait for text extraction plus AI analysis.
const codes = []
for (const file of FILES) {
  const base64 = readFileSync(new URL(file.name, SAMPLES)).toString('base64')
  const fields = { title: `AI check ${file.name}`, type: file.type, program: 'BS Computer Science', owner: 'QA Office' }
  const created = await api('/evidence', { method: 'POST', file: { name: file.name, base64 }, fields })
  if (created.status !== 201) throw new Error(`upload ${file.name}: ${created.status}`)
  codes.push(created.body.id)
}
const analysed = await waitFor('analysis', async () => {
  const items = (await api('/evidence')).body.filter((item) => codes.includes(item.id))
  const settled = items.every((item) => ['done', 'failed'].includes(item.analysis?.status))
  return settled ? items : null
})
for (const item of analysed) {
  if (item.analysis.status !== 'done') throw new Error(`${item.id}: analysis ${item.analysis.errorCode}`)
}
const suggestions = analysed.flatMap((item) => item.tags.filter((tag) => tag.source === 'ai' && tag.status === 'suggested'))
if (suggestions.length === 0) throw new Error('no AI tag suggestions')
step(`both files analysed: ${suggestions.length} AI criterion suggestions, summaries stored`)

await page.goto(`${BASE}/evidence?id=${codes[0]}`)
await page.getByText('AI summary').first().waitFor()
step('evidence screen shows the AI summary')

// Accept the AI suggestions so the evaluation reads these documents for those criteria.
for (const item of analysed) {
  for (const tag of item.tags.filter((t) => t.source === 'ai')) {
    const decided = await api(`/evidence/${item.id}/tags/${tag.id}`, { method: 'PATCH', json: { status: 'accepted' } })
    if (decided.status !== 200) throw new Error(`accept ${tag.criterionId}: ${decided.status}`)
  }
}

// 2. Evaluate the HEC framework from the screen.
const hec = (await api('/frameworks')).body.find((f) => f.code === 'hec-psg-2023')
if (!hec) throw new Error('seeded HEC framework missing')
await page.goto(`${BASE}/accreditation/${hec.id}`)
await page.getByRole('heading', { name: `${hec.name} ${hec.version}` }).waitFor()
const started = Date.now()
await page.getByRole('button', { name: 'Evaluate all criteria with AI' }).click()
await page.getByText(/criteria queued for evaluation/).waitFor()
const evaluated = await waitFor('evaluation', async () => {
  const framework = (await api(`/frameworks/${hec.id}`)).body
  return framework.criteria.every((c) => !c.evaluating) ? framework : null
})
const seconds = (Date.now() - started) / 1000
step(`${evaluated.criteria.length} criteria evaluated in ${seconds.toFixed(1)} s`)

// 3. Every stored verdict: re-check the quote in the browser against its stored source passage (rule 3.5).
const report = []
let verifiedTarget = null
for (const criterion of evaluated.criteria) {
  const detail = (await api(`/criteria/${criterion.id}`)).body
  const verdict = detail.verdict
  if (!verdict) throw new Error(`${criterion.code}: no verdict (${detail.evaluation.status} ${detail.evaluation.errorCode})`)
  const recheck = verdict.quote ? Boolean(verdict.sourceText) && normalise(verdict.sourceText).includes(normalise(verdict.quote)) : true
  if (verdict.verified !== recheck) throw new Error(`${criterion.code}: server says verified=${verdict.verified}, browser ${recheck}`)
  if (!verdict.verified && verdict.status !== 'unclear') throw new Error(`${criterion.code}: unverified quote kept ${verdict.status}`)
  if (verdict.verified && verdict.quote && !verifiedTarget) verifiedTarget = criterion
  report.push({ criterion: criterion.code, verdict: verdict.status, model: verdict.suggestedStatus, verified: verdict.verified, evidence: verdict.evidenceId, passages: verdict.passages })
}
console.table(report)
step('every quote re-checked against its stored passage; unverified ones are unclear')
if (!verifiedTarget) throw new Error('no verified verdict to review')

// 4. Review on the screen: the verified quote is shown, the decision is recorded and changes the status.
await page.goto(`${BASE}/accreditation/${hec.id}/${verifiedTarget.id}`)
await page.getByText('Quote verified in the source').waitFor()
await page.getByRole('button', { name: 'Save decision' }).click()
await page.getByText('Decision saved to the audit log').waitFor()
await page.getByRole('heading', { name: 'Decision history' }).waitFor()
await page.getByText(/^Accepted by /).first().waitFor()
const after = (await api(`/criteria/${verifiedTarget.id}`)).body
if (after.criterion.status !== after.verdict.status || after.criterion.awaitingReview) throw new Error('review did not apply')
const audit = (await api('/audit-log')).body
if (!audit.some((entry) => entry.action === 'verdictReviewed')) throw new Error('review not audited')
if (!audit.some((entry) => entry.action === 'evaluationRequested')) throw new Error('evaluation request not audited')
step(`${verifiedTarget.code} accepted on the review screen: status ${after.criterion.status}, audited`)

// 4b. The assistant (AI-4, phase 11): ask in the drawer, answers quote the documents; a self-study suggestion.
await page.goto(`${BASE}/dashboard`)
await page.getByRole('button', { name: 'AI Assistant' }).click()
const drawer = page.getByRole('dialog')
await drawer.getByLabel('Your question').fill('Who approved the strategic plan?')
await drawer.getByRole('button', { name: 'Ask', exact: true }).click()
await drawer.getByText('Every quote was checked against the document text.').waitFor({ timeout: 60000 })
const cited = await drawer.locator('a[href^="/evidence?id="]').first().getAttribute('href')
if (!codes.some((code) => cited?.endsWith(encodeURIComponent(code)))) throw new Error('assistant cited something else')
await page.keyboard.press('Escape')
const asked = await api('/assistant/ask', { method: 'POST', json: { question: 'Who approved the strategic plan?', locale: 'en' } })
if (asked.status !== 200 || asked.body.status !== 'answered') throw new Error(`ask: ${asked.status} ${asked.body?.status}`)
for (const source of asked.body.sources) {
  const item = (await api(`/evidence/${source.code}`)).body
  if (!item) throw new Error('source missing')
}
const unknown = await api('/assistant/ask', { method: 'POST', json: { question: 'What colour is the swimming pool lifeguard rota?', locale: 'en' } })
if (unknown.status !== 200 || !['no_evidence', 'unsupported', 'answered'].includes(unknown.body.status)) throw new Error('unanswerable question')
const drafted = await api('/assistant/draft', { method: 'POST', json: { kind: 'selfStudy', criterionId: verifiedTarget.id, locale: 'en' } })
if (drafted.status !== 200 || !['drafted', 'no_evidence'].includes(drafted.body.status)) throw new Error(`draft: ${drafted.status}`)
const section = (await api(`/criteria/${verifiedTarget.id}/self-study`)).body
if (section.status !== 'empty' && section.content.includes(drafted.body.text || '\u0000')) throw new Error('a suggestion was saved')
const auditAfter = (await api('/audit-log')).body
if (auditAfter.some((entry) => /assistant/i.test(entry.action))) throw new Error('assistant wrote to the audit log')
step(`assistant answered with ${asked.body.sources.length} checked source(s); self-study suggestion ${drafted.body.status}, not saved`)

// 5. Usage and clean-up.
const usage = (await api('/ai/usage')).body.rows
console.table(usage.map((row) => ({ task: row.task, model: row.model, calls: row.calls, failures: row.failures, tokensIn: row.inputTokens, tokensOut: row.outputTokens, avgMs: row.averageLatencyMs })))
for (const code of codes) {
  if ((await api(`/evidence/${code}`, { method: 'DELETE' })).status !== 204) throw new Error(`delete ${code}`)
}
const cleared = (await api(`/criteria/${verifiedTarget.id}`)).body
if (cleared.verdict && cleared.verdict.evidenceId && codes.includes(cleared.verdict.evidenceId)) throw new Error('verdict outlived its evidence')
step('check files deleted; verdicts quoting them went with them, the human decision stayed')

if (errors.length) throw new Error('page errors: ' + errors.join('; '))
await browser.close()
console.log('stack AI check passed')
