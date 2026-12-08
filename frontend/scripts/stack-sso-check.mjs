// Phase 10 stack check (AUTH-3, single sign-on), against the TEST-ONLY Dex stand-in (deploy/test/sso). Never run
// against a real site. Start the stack with the stand-in first:
//   bash ../deploy/test/sso/setup.sh
//   cd ../deploy/vm && docker compose -f docker-compose.yml -f ../test/sso/compose.yaml --profile sso-test up -d --no-build
// then from frontend/: node scripts/stack-sso-check.mjs
//
// A throwaway Super Admin creates a university on Basic and sets up single sign-on in the console with Dex's issuer
// (the secret is read from deploy/test/sso/runtime and never printed; the database holds it encrypted). Modes are
// refused on Basic and accepted on Enterprise; Required stays locked until one successful sign-in. Dex's synthetic
// person (kilgore@kilgore.trout) is refused before an invitation, then signs in through the browser and is linked.
// In Required mode their emailed link is withheld, while the university's administrator still signs in by link.
// The administrator clears the link (audited, emailed; no role or mode change) and the next sign-in links again.
// Off, and a plan without single sign-on, both stop the offer. Removing the set-up ends it. Everything it creates
// is deleted at the end.
import { chromium } from '@playwright/test'
import { createHmac } from 'node:crypto'
import { execSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const RUNTIME = new URL('../../deploy/test/sso/runtime/', import.meta.url)
const ISSUER = 'https://idp.localhost:5556/dex'
const DOMAIN = 'kilgore.trout'
const PERSON = `kilgore@${DOMAIN}` // Dex's mock connector always signs in this synthetic person
const RUN = Date.now().toString(36).toLowerCase()
const OWNER = `sso.owner.${RUN}@example.edu`
const UNI_ADMIN = `sso.admin.${RUN}@${DOMAIN}`
const SLUG = `sso-check-${RUN}`
const UNI_NAME = `SSO Check University ${RUN}`
const step = (m) => console.log('ok -', m)
const fail = (m) => {
  throw new Error(m)
}

const psql = (sql) => execSync(`docker compose exec -T db psql -U postgres -d eqms -Atqc "${sql}"`, { cwd: VM }).toString().trim()
const cli = (args) =>
  spawnSync('docker', ['compose', 'run', '--rm', '--no-deps', 'migrate', 'python', '-m', 'app.cli', ...args], {
    cwd: VM,
    encoding: 'utf-8',
  })

function cleanup() {
  if (psql(`SELECT count(*) FROM universities WHERE slug = '${SLUG}'`) !== '0') cli(['delete-university', SLUG, '--confirm', SLUG])
  psql(`DELETE FROM platform_admins WHERE email = '${OWNER}'`)
}

process.on('uncaughtException', (e) => {
  const message = String(e?.message ?? e)
    .replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>')
    .replace(/(code|state)=[A-Za-z0-9_.~-]+/g, '$1=<redacted>')
    .replace(/(eqms_[a-z]+)=[^\s;]+/g, '$1=<redacted>')
  console.error('FAIL -', message)
  try {
    cleanup()
  } catch {}
  process.exit(1)
})

/** RFC 6238 code for the current 30-second step (HMAC-SHA1, 6 digits) from a base32 secret. */
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const char of secret.toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const hmac = createHmac('sha1', key).update(counter).digest()
  const offset = hmac[19] & 0xf
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

function mailFor(email, kind) {
  const out = execSync('docker compose exec -T api tail -80 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  return out.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.to === email && (!kind || m.kind === kind)).at(-1) ?? null
}

async function waitForMail(email, kind, before) {
  for (let i = 0; i < 20; i++) {
    const found = mailFor(email, kind)
    if (found && found.sent_at !== before) return found
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  fail(`no ${kind} email for ${email}`)
}

const linkIn = (mail) => mail.body.match(/https:\/\/\S+#token=[A-Za-z0-9_-]+/)[0]

/** A same-origin call from inside the page (the browser resolves *.localhost; Node may not). */
const call = (page, path, init = {}) =>
  page.evaluate(
    async ([url, options]) => {
      const response = await fetch(url, options)
      const text = await response.text()
      return { status: response.status, text, json: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : null }
    },
    [`/api/v1${path}`, init],
  )

const write = async (page, path, method, body) => {
  // The console has its own session and CSRF token.
  const csrfPath = path.startsWith('/platform/') ? '/platform/auth/csrf' : '/auth/csrf'
  const csrf = (await call(page, csrfPath, { method: 'POST' })).json.csrfToken
  return call(page, path, {
    method,
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function watch(page) {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/status of (401|402|403|404|405|409|422)/.test(m.text()) && errors.push(m.text()))
  return errors
}

/** The sign-in form for an address of the configured domain, up to the choice it offers. */
async function chooseSignIn(page, email) {
  await page.goto(`${BASE}/sign-in`)
  await page.getByLabel('Work email').fill(email)
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
}

/** Through Dex and back: Dex's mock connector signs in its synthetic person without a password. */
async function universitySignIn(page) {
  await chooseSignIn(page, PERSON)
  await page.getByRole('link', { name: 'Continue with your university sign-in' }).click()
  await page.waitForURL((url) => url.pathname === '/dashboard' || url.pathname === '/sign-in/sso-refused', { timeout: 20_000 })
  return new URL(page.url())
}

/** Clicks a mode button in the console and waits until the saved mode is shown as pressed. */
async function setMode(page, label) {
  const button = page.getByRole('button', { name: label, exact: true })
  await button.click()
  await page.locator(`button[aria-pressed="true"]`, { hasText: label }).waitFor()
}

const universityId = () => psql(`SELECT id FROM universities WHERE slug = '${SLUG}'`)
const personRow = () => psql(`SELECT status || '|' || role || '|' || coalesce(sso_subject, '') FROM users WHERE email = '${PERSON}'`)
const auditCount = (action) =>
  Number(psql(`SELECT count(*) FROM audit_log WHERE university_id = '${universityId()}' AND action = '${action}'`))

// 0. Preconditions: the stand-in is prepared and no earlier run left the domain or the person behind.
const clientSecret = readFileSync(new URL('client-secret', RUNTIME), 'utf-8').trim()
if (!clientSecret) fail('run deploy/test/sso/setup.sh first')
if (psql(`SELECT count(*) FROM sso_domains WHERE domain = '${DOMAIN}'`) !== '0') fail(`${DOMAIN} is already configured`)
if (psql(`SELECT count(*) FROM users WHERE email = '${PERSON}'`) !== '0') fail(`${PERSON} already exists`)
const added = cli(['add-platform-admin', OWNER, 'SSO Check Owner'])
if (added.status !== 0) fail('add-platform-admin failed')
const totpKey = /Authenticator key \(shown once\): ([A-Z2-7]{32})/.exec(added.stderr)?.[1] ?? ''
if (!totpKey) fail('unexpected key format')

const browser = await chromium.launch()
const consoleContext = await browser.newContext({ ignoreHTTPSErrors: true })
const page = await consoleContext.newPage()
const consoleErrors = watch(page)

// 1. Console sign-in and a new university on Basic, whose first administrator is in the SSO domain.
await page.goto(`${BASE}/platform/sign-in`)
const ownerBefore = mailFor(OWNER, 'login_link')?.sent_at
await page.getByLabel('Work email').fill(OWNER)
await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
await page.getByText('Check your email').waitFor()
await page.goto(linkIn(await waitForMail(OWNER, 'login_link', ownerBefore)))
await page.getByLabel('Authenticator code').fill(totp(totpKey))
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${BASE}/platform/universities`)
await page.getByRole('button', { name: 'Add university' }).click()
const create = page.getByRole('dialog')
await create.getByLabel('University name').fill(UNI_NAME)
await create.getByLabel('Short name (for links and commands)').fill(SLUG)
await create.getByLabel('Primary regulator').selectOption({ index: 1 })
await create.getByLabel('First administrator’s name').fill('SSO Check Admin')
await create.getByLabel('First administrator’s work email').fill(UNI_ADMIN)
await create.getByRole('button', { name: 'Add university' }).click()
await page.getByText(`${UNI_NAME} added.`, { exact: false }).waitFor()
await page.getByRole('link', { name: `Manage ${UNI_NAME}` }).click()
await page.getByRole('heading', { name: 'Single sign-on' }).waitFor()
step('Super Admin signed in; university created on Basic')

// 2. Set-up in the console. Shared or wrong issuers are refused before anything is stored.
const sso = `/platform/universities/${universityId()}/sso`
const shared = await write(page, sso, 'PUT', {
  provider: 'entra',
  tenant: 'common',
  clientId: 'x',
  clientSecret: 'x',
  domains: [DOMAIN],
})
if (shared.status !== 422) fail(`Entra common answered ${shared.status}`)
const wrongIssuer = await write(page, sso, 'PUT', {
  provider: 'oidc',
  issuer: `${ISSUER}/other`,
  clientId: 'eqms-sso-test',
  clientSecret: 'x',
  domains: [DOMAIN],
})
if (wrongIssuer.status !== 422) fail(`a different issuer answered ${wrongIssuer.status}`)
if (psql(`SELECT count(*) FROM sso_configs WHERE university_id = '${universityId()}'`) !== '0') fail('a refused set-up was stored')

await page.getByLabel('Provider type').selectOption('oidc')
await page.getByLabel('Issuer URL').fill(ISSUER)
await page.getByLabel('Client ID').fill('eqms-sso-test')
await page.getByLabel('Client secret', { exact: true }).fill(clientSecret)
await page.getByLabel('Email domains').fill(DOMAIN)
await page.getByRole('button', { name: 'Save and check provider' }).click()
await page.getByText('Single sign-on saved.', { exact: false }).waitFor()
await page.getByText('idp.localhost', { exact: true }).waitFor()
const stored = psql(`SELECT client_secret_enc FROM sso_configs WHERE university_id = '${universityId()}'`)
if (!stored.startsWith('enc1:') || stored.includes(clientSecret)) fail('the client secret is not encrypted at rest')
const shown = await call(page, sso)
if (shown.text.includes(clientSecret) || shown.text.includes('enc1:')) fail('the console API returned the secret')
if (!shown.json.redirectUri.endsWith('/api/v1/auth/sso/callback') || shown.json.endpointHosts.join() !== 'idp.localhost') {
  fail(`console shows ${shown.json.redirectUri} ${shown.json.endpointHosts}`)
}
step('shared and mismatched issuers refused; set-up saved with the secret encrypted and never returned')

// 3. Modes: refused on Basic; on Enterprise Optional works and Required waits for a successful sign-in.
const optionalButton = page.getByRole('button', { name: 'Optional', exact: true })
if (!(await optionalButton.isDisabled())) fail('Optional is offered on Basic')
if ((await write(page, `${sso}/mode`, 'PUT', { mode: 'optional' })).status !== 402) fail('Optional accepted on Basic')
await page.getByLabel('Plan', { exact: true }).selectOption('enterprise')
await page.getByRole('button', { name: 'Save plan' }).click()
await page.getByText('Plan saved.').waitFor()
await page.reload()
await setMode(page, 'Optional')
if (!(await page.getByRole('button', { name: 'Required', exact: true }).isDisabled())) fail('Required offered before a sign-in')
const unproven = await write(page, `${sso}/mode`, 'PUT', { mode: 'required' })
if (unproven.status !== 409 || unproven.json?.error !== 'sso_not_proven') fail(`Required before a sign-in answered ${unproven.text}`)
step('modes refused on Basic; Optional on Enterprise; Required locked until a successful sign-in')

// 4. The university's administrator signs in by link (the form offers both) and invites nobody yet.
const admin = await browser.newContext({ ignoreHTTPSErrors: true })
const adminPage = await admin.newPage()
const adminErrors = watch(adminPage)
const adminBefore = mailFor(UNI_ADMIN, 'login_link')?.sent_at
await chooseSignIn(adminPage, UNI_ADMIN)
await adminPage.getByRole('link', { name: 'Continue with your university sign-in' }).waitFor()
await adminPage.getByRole('button', { name: 'Email me a link instead' }).click()
await adminPage.getByText('Check your email').waitFor()
await adminPage.goto(linkIn(await waitForMail(UNI_ADMIN, 'login_link', adminBefore)))
await adminPage.waitForURL(`${BASE}/dashboard`)
step('Optional: the form offers university sign-in, and the administrator signs in by emailed link')

// 5. Without an invitation the provider's sign-in is refused, with a generic reason.
const person = await browser.newContext({ ignoreHTTPSErrors: true })
const personPage = await person.newPage()
const personErrors = watch(personPage)
let landed = await universitySignIn(personPage)
if (landed.pathname !== '/sign-in/sso-refused' || landed.searchParams.get('reason') !== 'generic') fail(`uninvited landed on ${landed}`)
if (psql(`SELECT count(*) FROM users WHERE email = '${PERSON}'`) !== '0') fail('a refused sign-in created an account')
if (auditCount('ssoSignInRefused') !== 1) fail('the refusal was not audited')
step('uninvited person refused after the provider sign-in, generic reason, audited, no account created')

// 6. Invited, the same person signs in through Dex and is linked, with an 8-hour SSO session.
const invited = await write(adminPage, '/users', 'POST', { email: PERSON, name: 'Kilgore Trout', role: 'faculty' })
if (invited.status !== 201) fail(`invite answered ${invited.status}`)
landed = await universitySignIn(personPage)
if (landed.pathname !== '/dashboard') fail(`invited person landed on ${landed}`)
const [status, role, subject] = personRow().split('|')
if (status !== 'active' || role !== 'faculty' || !subject.startsWith('sub:')) fail(`after first sign-in: ${status} ${role} ${subject ? 'linked' : 'unlinked'}`)
const hours = Number(
  psql(
    `SELECT round(extract(epoch FROM s.expires_at - s.created_at) / 3600) FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE u.email = '${PERSON}' AND s.method = 'sso' ORDER BY s.created_at DESC LIMIT 1`,
  ),
)
if (hours < 0 || hours > 8) fail(`SSO session lasts ${hours} hours`)
const me = (await call(personPage, '/auth/me')).json
if (me?.email !== PERSON) fail('the SSO session does not reach the API')
if ((await personPage.context().cookies()).some((c) => c.name.includes('eqms_sso'))) fail('the sign-in cookie outlived the callback')
step('invited person signed in through the provider: linked, active, session at most 8 hours')

// 7. Replaying the finished callback is refused.
const replay = await personPage.goto(`${BASE}/api/v1/auth/sso/callback?state=used&code=used`)
if (!personPage.url().includes('/sign-in/sso-refused')) fail(`callback replay answered ${replay?.status()} at ${personPage.url()}`)
step('a callback without its started sign-in is refused')

// 8. Required: the person's emailed link is withheld; the administrator still signs in by link.
await page.reload()
await setMode(page, 'Required')
const personLinkBefore = mailFor(PERSON, 'login_link')?.sent_at
await chooseSignIn(personPage, PERSON)
await personPage.getByRole('button', { name: 'Administrators and external reviewers: email me a link' }).click()
await personPage.getByText('Check your email').waitFor()
await personPage.waitForTimeout(1500)
if (mailFor(PERSON, 'login_link')?.sent_at !== personLinkBefore) fail('Required mode sent a link to a faculty member')
const breakGlassBefore = mailFor(UNI_ADMIN, 'login_link')?.sent_at
await chooseSignIn(adminPage, UNI_ADMIN)
await adminPage.getByRole('button', { name: 'Administrators and external reviewers: email me a link' }).click()
await adminPage.getByText('Check your email').waitFor()
await adminPage.goto(linkIn(await waitForMail(UNI_ADMIN, 'login_link', breakGlassBefore)))
await adminPage.waitForURL(`${BASE}/dashboard`)
step('Required: faculty get no emailed link; the University Admin still signs in by link')

// 9. The administrator sees the set-up and clears the person's link: audited, emailed, nothing else changes.
await adminPage.goto(`${BASE}/admin`)
await adminPage.getByRole('tab', { name: 'Single sign-on' }).click()
await adminPage.getByText('Required: university sign-in').waitFor()
await adminPage.getByRole('tab', { name: 'Users' }).click()
const clearedBefore = mailFor(PERSON, 'sso_link_cleared')?.sent_at
await adminPage.getByRole('button', { name: 'Clear the university sign-in link for Kilgore Trout' }).click()
await adminPage.getByRole('dialog').getByRole('button', { name: 'Clear link' }).click()
await adminPage.getByText('The university sign-in link for Kilgore Trout was cleared.', { exact: false }).waitFor()
await waitForMail(PERSON, 'sso_link_cleared', clearedBefore)
const [statusAfter, roleAfter, subjectAfter] = personRow().split('|')
if (subjectAfter || roleAfter !== 'faculty' || statusAfter !== 'active') fail('clearing changed more than the link')
if (psql(`SELECT mode FROM sso_configs WHERE university_id = '${universityId()}'`) !== 'required') fail('clearing changed the mode')
if (auditCount('ssoLinkCleared') !== 1) fail('clearing was not audited')
landed = await universitySignIn(personPage)
if (landed.pathname !== '/dashboard' || !personRow().split('|')[2]) fail('the next sign-in did not link again')
step('link cleared by the administrator (audited, emailed, role and mode kept); next sign-in links again')

// 10. Off, and a plan without single sign-on, both stop the offer. Removing ends the set-up.
const offered = async () => (await call(personPage, '/auth/sso/discover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: PERSON }) })).json?.sso
await page.reload()
await setMode(page, 'Off')
if (await offered()) fail('Off still offers university sign-in')
await setMode(page, 'Optional')
if (!(await offered())) fail('Optional does not offer university sign-in')
await page.getByLabel('Plan', { exact: true }).selectOption('pro')
await page.getByRole('button', { name: 'Save plan' }).click()
await page.getByText('Plan saved.').waitFor()
if (await offered()) fail('a plan without single sign-on still offers it')
await page.reload()
await page.getByRole('button', { name: 'Remove single sign-on' }).click()
await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
await page.getByText('Single sign-on removed.').waitFor()
if (psql(`SELECT count(*) FROM sso_configs WHERE university_id = '${universityId()}'`) !== '0') fail('the set-up was not removed')
step('Off and a downgraded plan stop the offer; removal deletes the set-up')

// 11. The audit trail, and no page errors.
for (const action of ['ssoConfigured', 'ssoModeChanged', 'ssoSignInRefused', 'ssoLinkCleared', 'ssoRemoved']) {
  if (auditCount(action) < 1) fail(`no ${action} in the audit log`)
}
const ssoSignIns = Number(
  psql(`SELECT count(*) FROM audit_log WHERE university_id = '${universityId()}' AND action = 'signedIn' AND details->>'method' = 'sso'`),
)
if (ssoSignIns !== 2) fail(`${ssoSignIns} SSO sign-ins audited, expected 2`)
const errors = [...consoleErrors, ...adminErrors, ...personErrors]
if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
step('audit trail complete; no page errors')

await browser.close()
cleanup()
step('cleaned up')
