// Phase 9 stack check (pilot readiness), through the screens and operator commands of a running stack (outbox
// notifier, REAL_DATA_ALLOWED off). The synthetic-data banner shows on every page and in the upload dialog; an
// External Reviewer invited without a date gets 30 days, the end is changed to 2 days ahead, and the reviewer then
// sees the access-ending banner; the Pilot readiness tab shows synthetic mode and the checklist; the operator sets
// and removes the university's end date (the tab follows) and is refused when recording an approval on a demo
// installation; the audit log names the change. Run from frontend/: node scripts/stack-pilot-check.mjs.
// Everything it creates is deleted at the end, and the university's end date is removed again.
import './localhost-dns.mjs'
import { chromium } from '@playwright/test'
import { execSync, spawnSync } from 'node:child_process'
import { writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const RUN = Date.now().toString(36).toLowerCase()
const REVIEWER = `pilot.rev.${RUN}@example.edu`
const step = (m) => console.log('ok -', m)
const fail = (m) => {
  throw new Error(m)
}
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
const state = { slug: null }

const psql = (sql) => execSync(`docker compose exec -T db psql -U postgres -d eqms -Atqc "${sql}"`, { cwd: VM }).toString().trim()
const cli = (args, extra = []) =>
  spawnSync('docker', ['compose', 'run', '--rm', '--no-deps', ...extra, 'migrate', 'python', '-m', 'app.cli', ...args], {
    cwd: VM,
    encoding: 'utf-8',
  })

function cleanup() {
  psql(`DELETE FROM users WHERE email = '${REVIEWER}'`)
  if (state.slug) cli(['set-access-end', state.slug, '--none'])
}

process.on('uncaughtException', (e) => {
  console.error('FAIL -', String(e?.message ?? e).replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>'))
  try {
    cleanup()
  } catch {}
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

async function api(page, method, path) {
  const csrf = (await (await page.request.post(`${BASE}/api/v1/auth/csrf`)).json()).csrfToken
  return page.request.fetch(`${BASE}/api/v1${path}`, { method, headers: { 'x-csrf-token': csrf } })
}

const browser = await chromium.launch()
const admin = await signIn(browser, 'stack.qa@example.edu')
const { page } = admin
state.slug = psql(
  "SELECT u.slug FROM universities u JOIN users p ON p.university_id = u.id WHERE p.email = 'stack.qa@example.edu'",
)
if (!state.slug) fail('no university for stack.qa')
step(`signed in as QA Director (${state.slug})`)

// The legal gate's visible half: every page, and where data comes in.
if ((await (await api(page, 'GET', '/auth/me')).json()).dataMode !== 'synthetic') fail('session is not synthetic')
await page.getByTestId('synthetic-data-banner').waitFor()
await page.goto(`${BASE}/evidence`)
await page.getByTestId('synthetic-data-banner').waitFor()
await page.getByRole('button', { name: 'Upload evidence' }).first().click()
await page.getByRole('dialog').getByText(/Upload synthetic test records only/).waitFor()
await page.keyboard.press('Escape')
step('synthetic-data banner on every page and in the upload dialog')

// Invite a reviewer without a date: 30 days.
await page.goto(`${BASE}/admin`)
await page.getByRole('button', { name: 'Invite user' }).click()
const dialog = page.getByRole('dialog', { name: 'Invite a user' })
await dialog.getByLabel('Name').fill(`Pilot Reviewer ${RUN}`)
await dialog.getByLabel('Work email').or(dialog.getByLabel('Email')).first().fill(REVIEWER)
await dialog.getByLabel('Role').selectOption('externalReviewer')
await dialog.getByText(/always have an end, at most 90 days ahead/).waitFor()
await dialog.getByRole('button', { name: /Send invitation|Invite/ }).click()
await dialog.waitFor({ state: 'hidden' })
const listed = async () => (await (await api(page, 'GET', '/users')).json()).find((u) => u.email === REVIEWER)
if ((await listed())?.accessExpiresOn !== day(30)) fail(`reviewer end is ${(await listed())?.accessExpiresOn}, expected ${day(30)}`)
const row = page.getByRole('row').filter({ hasText: REVIEWER })
await row.waitFor()
step('reviewer invited without a date gets 30 days, shown in the list')

// Too long is refused in the dialog; 2 days ahead is saved.
await row.getByRole('button', { name: /Change when access ends/ }).click()
const change = page.getByRole('dialog')
await change.getByLabel(/Last day of access/).fill(day(120))
await change.getByRole('button', { name: 'Save' }).click()
await change.getByText(/at most 90 days ahead/).first().waitFor()
await change.getByLabel(/Last day of access/).fill(day(2))
await change.getByRole('button', { name: 'Save' }).click()
await page.getByText(/now has an end date/).first().waitFor()
if ((await listed())?.accessExpiresOn !== day(2)) fail('end date not changed')
step('end date refused past 90 days, then changed to 2 days ahead')

// The reviewer sees when access ends.
const reviewer = await signIn(browser, REVIEWER)
await reviewer.page.getByTestId('access-ending-banner').waitFor()
await reviewer.page.getByTestId('synthetic-data-banner').waitFor()
if (reviewer.errors.length) fail(`reviewer page errors: ${reviewer.errors.join(' | ')}`)
await reviewer.context.close()
step('reviewer sees the access-ending and synthetic-data banners')

// Pilot readiness tab, then the operator's university end date.
await page.getByRole('tab', { name: 'Pilot readiness' }).click()
const panel = page.getByTestId('pilot-panel')
await panel.getByText('Synthetic data only', { exact: true }).waitFor()
await panel.getByText('No approval recorded.').waitFor()
await panel.getByRole('listitem').nth(5).waitFor()
const set = cli(['set-access-end', state.slug, '--on', day(60)])
if (set.status !== 0) fail(`set-access-end failed: ${set.stderr.slice(-300)}`)
if (JSON.parse(set.stdout.trim().split('\n').at(-1)).universityAccessExpiresOn !== day(60)) fail('status has no end date')
await page.reload()
await page.getByRole('tab', { name: 'Pilot readiness' }).click()
await panel.getByText('No end date').waitFor({ state: 'detached' })
const cleared = cli(['set-access-end', state.slug, '--none'])
if (cleared.status !== 0 || JSON.parse(cleared.stdout.trim().split('\n').at(-1)).universityAccessExpiresOn !== null) fail('end not removed')
step('pilot tab shows synthetic mode and checklist; operator sets and removes the university end')

// A demo installation refuses an approval.
const file = join(tmpdir(), `approval-${RUN}.json`)
writeFileSync(
  file,
  JSON.stringify({
    approvedBy: 'Synthetic Approver',
    approverRole: 'Test',
    approvedOn: day(0),
    agreementRef: 'T',
    legalReviewRef: 'T',
    securityReviewRef: 'T',
    labelCheckRef: 'T',
  }),
)
const refused = cli(['approve-real-data', state.slug, '/tmp/approval.json'], ['-v', `${file}:/tmp/approval.json:ro`])
rmSync(file)
if (refused.status === 0 || !/REAL_DATA_ALLOWED/.test(refused.stdout + refused.stderr)) fail('approval was not refused')
if (psql(`SELECT count(*) FROM real_data_approvals`) !== '0') fail('an approval was stored')
step('approval refused on a demo installation, nothing stored')

await page.getByRole('tab', { name: 'Audit log' }).click()
await page.locator('tbody').getByText('Changed when access ends').first().waitFor()
await page.locator('tbody').getByText('Changed when the university’s access ends').first().waitFor()
if (admin.errors.length) fail(`admin page errors: ${admin.errors.join(' | ')}`)
step('audit log names the access changes')

await browser.close()
cleanup()
step('cleaned up')
