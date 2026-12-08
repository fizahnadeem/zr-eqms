// Phase 4 stack check (exit test: "Arabic and English files processed"). Against a running stack:
// uploads the synthetic files in samples/evidence, waits for the worker, and checks language, OCR, key phrases
// and identifier removal for each; then the evidence screen, criterion links, framework list, refusal of a
// disguised file, and deletion. Needs stack.qa@example.edu (qaDirector), see deploy/vm/README.md.
// Run from frontend/: node scripts/stack-evidence-check.mjs. Tokens and document text are never printed.
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const SAMPLES = new URL('../../samples/evidence/', import.meta.url)
const USER = 'stack.qa@example.edu'

// Same expectations as worker/tests/make_samples.py SAMPLES.
const FILES = [
  { name: 'en-policy.pdf', type: 'policy', language: 'en', scanned: false, phrases: ['Board of Governors approved the vision', 'Quality Enhancement Cell'] },
  { name: 'ar-minutes.pdf', type: 'minutes', language: 'ar', scanned: false, phrases: ['لجنة ضمان الجودة', 'مصفوفة ربط مخرجات التعلم', 'الإجراءات التصحيحية'] },
  { name: 'en-scan.png', type: 'courseReport', language: 'en', scanned: true, phrases: ['Annual Program Review', 'exit survey', 'capstone rubric'] },
  { name: 'ar-scan.pdf', type: 'courseReport', language: 'ar', scanned: true, phrases: ['خطة التحسين', 'مخرجات التعلم', 'مجلس الكلية'] },
  { name: 'mixed-syllabus.docx', type: 'syllabus', language: 'mixed', scanned: false, phrases: ['Data Structures', 'حل المشكلات'] },
  { name: 'kpi-dataset.xlsx', type: 'dataset', language: 'mixed', scanned: false, phrases: ['Retention', 'علوم الحاسب'] },
]
const IDENTIFIERS = ['alnoor.example', '1234567']

process.on('uncaughtException', (e) => {
  console.error(String(e?.message ?? e).replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>'))
  process.exit(1)
})
const step = (m) => console.log('ok -', m)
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

// API calls run inside the signed-in page: same cookie, CSRF token from /auth/csrf.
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

// 1. Upload the first file through the screen, the rest through the API.
await page.goto(`${BASE}/evidence`)
await page.getByText(/live records/).waitFor()
await page.getByRole('button', { name: 'Upload evidence' }).click()
const dialog = page.getByRole('dialog')
await dialog.getByLabel('File').setInputFiles(new URL(FILES[0].name, SAMPLES).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
await dialog.getByLabel('Document title').fill(`Stack check ${FILES[0].name}`)
await dialog.getByLabel('Program').fill('BS Computer Science')
await dialog.getByLabel('Owner').fill('QA Office')
await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()
await dialog.waitFor({ state: 'hidden' })
const codes = {}
const started = {}
const listed = await api('/evidence')
const first = listed.body.filter((item) => item.title === `Stack check ${FILES[0].name}`).at(-1)
codes[FILES[0].name] = first.id
started[FILES[0].name] = Date.now()
step(`uploaded ${FILES[0].name} through the screen as ${first.id}`)
for (const file of FILES.slice(1)) {
  const base64 = readFileSync(new URL(file.name, SAMPLES)).toString('base64')
  const fields = { title: `Stack check ${file.name}`, type: file.type, program: 'BS Computer Science', owner: 'QA Office' }
  const created = await api('/evidence', { method: 'POST', file: { name: file.name, base64 }, fields })
  if (created.status !== 201) throw new Error(`upload ${file.name}: ${created.status} ${JSON.stringify(created.body)}`)
  codes[file.name] = created.body.id
  started[file.name] = Date.now()
}
step('uploaded the other five files through the API')

// 2. Wait for the worker.
const done = {}
const deadline = Date.now() + 180_000
while (Object.keys(done).length < FILES.length && Date.now() < deadline) {
  const items = (await api('/evidence')).body
  for (const file of FILES) {
    const item = items.find((candidate) => candidate.id === codes[file.name])
    if (!done[file.name] && item && (item.processing === 'ready' || item.processing === 'failed')) {
      done[file.name] = { item, seconds: (Date.now() - started[file.name]) / 1000 }
    }
  }
  await page.waitForTimeout(1000)
}
if (Object.keys(done).length < FILES.length) throw new Error('processing did not finish in 3 minutes')

// 3. Check each result.
const report = []
for (const file of FILES) {
  const { item, seconds } = done[file.name]
  if (item.processing !== 'ready') throw new Error(`${file.name}: ${item.processing} ${item.processingError}`)
  const text = (await api(`/evidence/${item.id}/text`)).body.pages.map((p) => p.text).join('\n')
  const found = file.phrases.filter((phrase) => text.includes(phrase)).length
  const leaked = IDENTIFIERS.filter((value) => text.includes(value)).length
  if (item.language !== file.language) throw new Error(`${file.name}: language ${item.language}`)
  if (item.scanned !== file.scanned) throw new Error(`${file.name}: scanned ${item.scanned}`)
  if (found !== file.phrases.length) throw new Error(`${file.name}: ${found}/${file.phrases.length} phrases`)
  if (leaked) throw new Error(`${file.name}: identifiers left in text`)
  report.push({ file: file.name, code: item.id, language: item.language, ocr: item.scanned, pages: item.pageCount, phrases: `${found}/${file.phrases.length}`, chars: text.length, seconds: Number(seconds.toFixed(1)) })
}
console.table(report)
step('all six files processed: language, OCR flag, key phrases and identifier removal correct')

// 4. The screen: status, extracted Arabic text, criterion link.
await page.goto(`${BASE}/evidence?id=${codes['ar-minutes.pdf']}`)
const detail = page.getByRole('region', { name: 'Stack check ar-minutes.pdf' }).or(page.locator('[aria-label="Stack check ar-minutes.pdf"]'))
await detail.getByText('Arabic', { exact: true }).waitFor()
await detail.getByRole('button', { name: 'Show extracted text' }).click()
await detail.getByText('لجنة ضمان الجودة').first().waitFor()
step('evidence screen shows language and extracted Arabic text')
await detail.getByLabel('Link to a criterion').selectOption({ index: 1 })
await detail.getByRole('button', { name: 'Link', exact: true }).click()
await detail.getByText('Linked by a person').waitFor()
step('criterion linked from the screen')

await page.goto(`${BASE}/accreditation`)
await page.getByRole('heading', { name: 'Your frameworks' }).waitFor()
await page.getByRole('row', { name: /HEC PSG-2023/ }).waitFor()
step('accreditation lists the university’s frameworks')

// 5. A disguised file is refused; deletion removes the record.
const fake = await api('/evidence', {
  method: 'POST',
  file: { name: 'invoice.pdf', base64: Buffer.from('<html><script>alert(1)</script></html>').toString('base64') },
  fields: { title: 'Disguised', type: 'other', program: 'BS Computer Science', owner: 'QA Office' },
})
if (fake.status !== 422 || fake.body.error !== 'file_content_mismatch') throw new Error(`disguised file: ${fake.status}`)
step('HTML disguised as PDF is refused (422 file_content_mismatch)')
for (const file of FILES) {
  const removed = await api(`/evidence/${codes[file.name]}`, { method: 'DELETE' })
  if (removed.status !== 204) throw new Error(`delete ${file.name}: ${removed.status}`)
}
if ((await api(`/evidence/${codes['en-policy.pdf']}`)).status !== 404) throw new Error('deleted record still visible')
step('stack-check records deleted (files, text and links with them)')

if (errors.length) throw new Error('page errors: ' + errors.join('; '))
await browser.close()
console.log('stack evidence check passed')
