// Phase 6 stack check of the "Delete my data" screen (EVD-3), signed in, against a running stack:
// a throwaway synthetic user signs in, opens Settings > Privacy and data, deletes their data, lands on the
// sign-in page with the backup expiry notice, and can no longer use the session. The last-administrator refusal
// is covered by api/tests/test_privacy.py; the database, file and backup side by deploy/vm/scripts/deletion-check.sh.
// Run from frontend/: node scripts/stack-deletion-check.mjs. Tokens are never printed.
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
const USER = `deletion.screen.${stamp}@example.edu`

process.on('uncaughtException', (e) => {
  console.error(String(e?.message ?? e).replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>'))
  process.exit(1)
})
const step = (m) => console.log('ok -', m)
const sh = (command) => execSync(command, { cwd: VM, env: { ...process.env, MSYS_NO_PATHCONV: '1' } }).toString()

sh(`docker compose run --rm --no-deps migrate python -m app.cli add-user ${USER} "Deletion Screen ${stamp}" faculty`)
const browser = await chromium.launch()
const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.goto(`${BASE}/sign-in`)
await page.getByLabel('Work email').fill(USER)
await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
await page.getByText(/expires after/).waitFor()
await page.waitForTimeout(500)
const line = sh(`docker compose exec -T api sh -c "grep '${USER}' /data/outbox/outbox.jsonl | tail -1"`)
const link = line.match(/https:\/\/[^\s"\<]+\/sign-in\/verify#token=[A-Za-z0-9_-]+/)
if (!link) throw new Error('no link in outbox')
await page.goto(link[0])
await page.waitForURL(`${BASE}/dashboard`)
step('throwaway faculty user signed in')

// Phase 11: email choices kept on the server, and "Download my data".
await page.goto(`${BASE}/settings`)
await page.getByRole('tab', { name: 'Notifications' }).click()
await page.getByRole('switch', { name: 'Evidence expiry' }).click()
await page.getByRole('button', { name: 'Save changes' }).click()
await page.getByText('Your choices are saved.').waitFor()
await page.reload()
await page.getByRole('tab', { name: 'Notifications' }).click()
if ((await page.getByRole('switch', { name: 'Evidence expiry' }).getAttribute('aria-checked')) !== 'false') {
  throw new Error('email choice not kept on the server')
}
await page.getByText('Not sent yet: your choice is saved for when this email is available.').first().waitFor()
step('email choices kept on the server across a reload')
await page.getByRole('tab', { name: 'Privacy and data' }).click()
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()])
const exported = JSON.parse(readFileSync(await download.path(), 'utf8'))
if (exported.profile.email !== USER || exported.profile.notificationPrefs.evidenceExpiry !== false) {
  throw new Error('export does not hold the profile and choices')
}
if (!exported.auditEntries.some((e) => e.action === 'notificationPreferencesChanged')) throw new Error('export misses own actions')
step('Download my data: profile, choices and own audit entries in the file')

await page.getByText(/Backup copies expire within 3 days/).waitFor()
await page.getByRole('button', { name: 'Request deletion' }).click()
await page.getByText(/you are signed out/).waitFor()
await page.getByRole('button', { name: 'Yes, delete my data' }).click()
await page.waitForURL(/\/sign-in\?deleted=\d{4}-\d{2}-\d{2}/)
await page.getByText(/Your account and data have been deleted/).waitFor()
step('deleted from the screen; sign-in page confirms and gives the backup expiry date')

const me = await page.evaluate(async () => (await fetch('/api/v1/auth/me')).status)
if (me !== 401) throw new Error(`session still valid (${me})`)
await page.goto(`${BASE}/dashboard`)
await page.waitForURL(/\/sign-in/)
// The database runs in this stack (standalone) or on the shared platform (EQMS_MODE=platform, deploy/vm/lib.sh).
const psql = process.env.EQMS_MODE === 'platform'
  ? `docker exec -i ${process.env.ZR_PG_CONTAINER ?? 'zr-platform-postgres-1'} psql -U zr_admin`
  : 'docker compose exec -T db psql -U postgres'
const left = sh(`${psql} -d eqms -tA -c "SELECT count(*) FROM users WHERE email = '${USER}'"`).trim()
if (left !== '0') throw new Error('user row left')
const outbox = sh('docker compose exec -T api tail -n 50 /data/outbox/outbox.jsonl').split(/\r?\n/).filter(Boolean)
const confirmed = outbox.map((entry) => JSON.parse(entry)).some((m) => m.kind === 'deletion_confirmed' && m.to === USER)
if (!confirmed) throw new Error('no confirmation email')
step('session gone, account gone, confirmation emailed')

if (errors.length) throw new Error('page errors: ' + errors.join('; '))
await browser.close()
console.log('stack deletion check passed')
