// Phase 11, slice 4 stack check (dashboard and reporting). Against a running stack: the dashboard's live cards
// (readiness from the seeded HEC framework, deadlines, insights and the AI digest), the audit log's filters and paging, server CSV exports
// (downloaded, formula-safe, audited) and the invoice print page, in English and Arabic. Needs stack.qa@example.edu
// (qaDirector, see deploy/vm/README.md). Run from frontend/: node scripts/stack-reporting-check.mjs.
// Tokens are never printed.
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const USER = 'stack.qa@example.edu'
const NUMBER_NOTE = 'stack-reporting-check'

process.on('uncaughtException', (e) => {
  console.error(String(e?.message ?? e).replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>'))
  process.exit(1)
})
const step = (m) => console.log('ok -', m)
const psql = (sql) => execSync(`docker compose exec -T db psql -U postgres -d eqms -Atqc "${sql}"`, { cwd: VM }).toString().trim()
const lastLink = () => {
  const line = execSync('docker compose exec -T api tail -1 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  const match = line.match(/https:\/\/[^\s"\\<]+\/sign-in\/verify#token=[A-Za-z0-9_-]+/)
  if (!match) throw new Error('no link in outbox')
  return match[0]
}

const browser = await chromium.launch()
const context = await browser.newContext({ ignoreHTTPSErrors: true, acceptDownloads: true })
const page = await context.newPage()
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

// 1. Dashboard: readiness and deadlines from the live modules.
await page.getByTestId('dashboard-live-cards').waitFor()
await page.getByText('Accreditation readiness').waitFor()
await page.getByText('Readiness score').waitFor()
await page.getByText('Upcoming deadlines and visits').waitFor()
const dashboard = await page.evaluate(async () => (await fetch('/api/v1/dashboard')).json())
if (!dashboard.readiness.length) throw new Error('no readiness')
step(`dashboard cards live: ${dashboard.readiness.length} framework(s), ${dashboard.deadlines.length} deadline(s), ${dashboard.programs.length} programme(s)`)

// 1b. Insights: signals naming their records, and the AI digest (demo provider) written from them only.
const insights = (await page.evaluate(async () => (await fetch('/api/v1/dashboard/insights')).json())).insights
await page.getByTestId('insights-card').getByText('Insights', { exact: true }).waitFor()
if (insights.length) {
  if (insights.some((i) => i.kind !== 'visitSoon' && !i.codes.length)) throw new Error('an insight without records')
  await page.getByRole('button', { name: 'Write an AI digest' }).click()
  await page.getByRole('region', { name: 'AI digest' }).waitFor({ timeout: 60000 })
  await page.getByRole('button', { name: 'Close' }).click()
}
step(`insights card: ${insights.length} signal(s)${insights.length ? ', AI digest written' : ''}`)

// 2. Audit log: filter by action, page, export the filtered entries.
await page.goto(`${BASE}/admin`)
await page.getByRole('tab', { name: 'Audit log' }).click()
await page.getByLabel('Action').selectOption('signedIn')
await page.getByRole('button', { name: 'Apply' }).click()
await page.locator('tbody tr').first().waitFor()
const actions = await page.locator('tbody tr td:nth-child(3)').allInnerTexts()
if (!actions.length || actions.some((a) => a !== 'Signed in')) throw new Error(`filter: ${actions.slice(0, 3).join(', ')}`)
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export these entries' }).click()])
const text = readFileSync(await download.path(), 'utf-8').replace(/^\uFEFF/, '')
const lines = text.trim().split(/\r?\n/)
if (lines[0] !== 'at,actor,action,target_type,target' || lines.slice(1).some((l) => !l.includes(',signedIn,'))) throw new Error('filtered export')
step(`audit log filtered (${actions.length} rows shown) and exported (${lines.length - 1} rows)`)

// 3. Users export from the Data exports tab, formula-safe, and audited.
await page.getByRole('tab', { name: 'Exports' }).click()
const [usersDownload] = await Promise.all([
  page.waitForEvent('download'),
  page.getByRole('row', { name: /Users/ }).getByRole('button', { name: 'Download CSV' }).click(),
])
const usersCsv = readFileSync(await usersDownload.path(), 'utf-8').replace(/^\uFEFF/, '')
if (!usersCsv.startsWith('name,email,role,status')) throw new Error('users export header')
if (usersCsv.split(/\r?\n/).slice(1).some((line) => /^[=+\-@]/.test(line))) throw new Error('formula cell')
const audited = await page.evaluate(async () => (await (await fetch('/api/v1/audit-log?action=dataExported&limit=5')).json()).map((e) => e.target))
if (!audited.includes('users') || !audited.includes('audit-log')) throw new Error('exports not audited')
step('users exported from the server and both exports audited')

// 4. Invoice print page, English and Arabic. A sent invoice is inserted for the check and removed after.
const university = psql(`SELECT university_id FROM users WHERE email = '${USER}'`)
psql(`DELETE FROM invoices WHERE notes = '${NUMBER_NOTE}'`)
const invoiceId = psql(
  `INSERT INTO invoices (university_id, plan, period_start, period_end, amount, currency, status, due_on, issued_on, notes, created_by_label) ` +
    `VALUES ('${university}', 'pro', '2027-01-01', '2027-12-31', 1250.50, 'USD', 'sent', '2027-01-15', '2026-12-09', '${NUMBER_NOTE}', 'stack check') RETURNING id`,
).split('\n')[0]
try {
  await page.goto(`${BASE}/admin?tab=plan`)
  await page.getByRole('link', { name: /^Print INV-/ }).first().waitFor()
  await page.goto(`${BASE}/admin/invoices/${invoiceId}/print`)
  await page.getByRole('heading', { name: 'Invoice' }).waitFor()
  await page.getByText('Billed to').waitFor()
  await page.getByText(/1,250\.50/).first().waitFor()
  await page.emulateMedia({ media: 'print' })
  if (await page.getByRole('button', { name: 'Print or save as PDF' }).isVisible()) throw new Error('print button visible in print')
  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => { document.cookie = 'eqms-locale=ar; path=/' })
  await page.reload()
  await page.getByRole('heading', { name: 'فاتورة' }).waitFor()
  await page.evaluate(() => { document.cookie = 'eqms-locale=en; path=/' })
  step('invoice print page in English and Arabic; controls hidden when printing')
} finally {
  psql(`DELETE FROM invoices WHERE notes = '${NUMBER_NOTE}'`)
}

if (errors.length) throw new Error('page errors: ' + errors.join('; '))
await browser.close()
console.log('stack reporting check passed')
