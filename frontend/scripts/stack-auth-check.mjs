// Phase 3 stack check: real email-link sign-in, admin writes and roles against a running stack (outbox notifier).
// Needs two users first (deploy/vm/README.md): stack.admin@example.edu (universityAdmin), stack.faculty@example.edu
// (faculty). Run from frontend/: node scripts/stack-auth-check.mjs. Tokens and email bodies are never printed.
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const lastLink = () => {
  const line = execSync('docker compose exec -T api tail -1 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  const match = line.match(/https:\/\/[^\s"\<]+\/sign-in\/verify#token=[A-Za-z0-9_-]+/)
  if (!match) throw new Error('no link in outbox')
  return match[0]
}
const step = (m) => console.log('ok -', m)
process.on('uncaughtException', (e) => {
  console.error(String(e?.message ?? e).replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>'))
  process.exit(1)
})

const browser = await chromium.launch()
const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.goto(`${BASE}/dashboard`)
if (!page.url().endsWith('/sign-in')) throw new Error('not redirected: ' + page.url())
step('signed-out visit redirects to /sign-in')
if (await page.getByRole('link', { name: 'Open the demo workspace' }).count()) throw new Error('demo link shown')

await page.getByLabel('Work email').fill('stack.admin@example.edu')
await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
await page.getByText(/expires after 15 minutes/).waitFor()
step('link requested (202)')
await page.waitForTimeout(500)
const link = lastLink()
await page.goto(link)
await page.waitForURL(`${BASE}/dashboard`)
step('verify -> dashboard')
const account = page.getByRole('button', { name: 'Account: Stack Admin' })
await account.waitFor()
if (await page.getByLabel('Demo role').count()) throw new Error('demo role switcher visible when signed in')
step('user menu replaces demo role switcher')

// reuse of the same link fails
const p2 = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage()
await p2.goto(link)
await p2.getByRole('heading', { name: 'This link cannot be used' }).waitFor()
step('link is single use')

await page.goto(`${BASE}/admin`)
await page.getByText(/live records/).waitFor()
await page.getByRole('row', { name: /Stack Faculty/ }).waitFor()
step('admin lists live users')
await page.getByRole('button', { name: 'Invite user' }).click()
const dialog = page.getByRole('dialog', { name: 'Invite a user' })
const invitee = `stack.invitee.${Date.now()}@example.edu`
await dialog.getByLabel('Name').fill('Stack Invitee')
await dialog.getByLabel('Work email').fill(invitee)
await dialog.getByRole('button', { name: 'Send invitation' }).click()
await page.getByText(`Invitation sent to ${invitee}.`).waitFor()
step('invite via API')
await page.getByRole('button', { name: 'Suspend Stack Faculty' }).click()
await page.getByRole('button', { name: 'Reactivate Stack Faculty' }).waitFor()
step('suspend via API')
await page.getByRole('button', { name: 'Reactivate Stack Faculty' }).click()
await page.getByRole('button', { name: 'Suspend Stack Faculty' }).waitFor()
step('reactivate via API')
await page.getByRole('tab', { name: 'Audit log' }).click()
for (const text of ['Signed in', 'Invited user', 'Suspended account', 'Reactivated account']) {
  await page.getByRole('row').filter({ hasText: text }).first().waitFor()
}
step('audit log shows signedIn, userInvited, accountSuspended, accountReactivated')

await account.click()
await page.getByRole('menuitem', { name: 'Sign out' }).click()
await page.waitForURL(`${BASE}/sign-in`)
await page.goto(`${BASE}/admin`)
await page.waitForURL(`${BASE}/sign-in`)
step('sign out ends the session')

// faculty cannot administer
await page.getByLabel('Work email').fill('stack.faculty@example.edu')
await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
await page.getByText(/expires after/).waitFor()
await page.waitForTimeout(500)
await page.goto(lastLink())
await page.waitForURL(`${BASE}/dashboard`)
await page.goto(`${BASE}/admin`)
await page.getByText('Administration is limited to QA Directors and University Admins.').waitFor()
const status = await page.evaluate(async () => (await fetch('/api/v1/users')).status)
if (status !== 403) throw new Error('faculty /users status ' + status)
step('faculty: admin screen restricted and API returns 403')

if (errors.length) throw new Error('page errors: ' + errors.join('; '))
await browser.close()

// The invitee never signs in: delete it so repeated runs leave no users behind.
const psql = process.env.EQMS_MODE === 'platform'
  ? `docker exec -i ${process.env.ZR_PG_CONTAINER ?? 'zr-platform-postgres-1'} psql -U zr_admin`
  : 'docker compose exec -T db psql -U postgres'
execSync(`${psql} -d eqms -qc "DELETE FROM users WHERE email = '${invitee}' AND status = 'invited'"`, { cwd: VM })
step('test invitee deleted')
console.log('stack check passed')
