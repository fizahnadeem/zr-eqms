// Phase 10 stack check (REG-1, regulators by region), through the Super Admin console of a running stack (outbox
// notifier). A throwaway Super Admin signs in with the emailed link and an authenticator code (computed here from
// the key from the command's one-time output, never printed); adds a regulator, uploads a rule document and imports a framework
// version; creates a university on the Basic plan with that regulator as primary. The university's first
// administrator then sees only that regulator, downloads the document and has the framework, and Basic's gates
// hold. Switching the framework off hides it; HEC as an extra is refused on Basic and accepted after moving to Pro
// (COM-1). An invoice goes from draft (console only) to sent (emailed, then shown in Administration) to paid.
// University sessions are refused by the console API. Run from frontend/:
// node scripts/stack-regulators-check.mjs. Everything it creates is deleted at the end.
import { chromium } from '@playwright/test'
import { createHmac } from 'node:crypto'
import { execSync, spawnSync } from 'node:child_process'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const RUN = Date.now().toString(36).toLowerCase()
const OWNER = `reg.owner.${RUN}@example.edu`
const UNI_ADMIN = `reg.admin.${RUN}@example.edu`
const CODE = `t-${RUN}`
const SLUG = `reg-check-${RUN}`
const UNI_NAME = `Regulator Check University ${RUN}`
const REG_NAME = `Check Regulator ${RUN}`
const step = (m) => console.log('ok -', m)
const fail = (m) => {
  throw new Error(m)
}
const state = { regulatorId: null }

const psql = (sql) => execSync(`docker compose exec -T db psql -U postgres -d eqms -Atqc "${sql}"`, { cwd: VM }).toString().trim()
const cli = (args) =>
  spawnSync('docker', ['compose', 'run', '--rm', '--no-deps', 'migrate', 'python', '-m', 'app.cli', ...args], {
    cwd: VM,
    encoding: 'utf-8',
  })

function cleanup() {
  if (psql(`SELECT count(*) FROM universities WHERE slug = '${SLUG}'`) !== '0') cli(['delete-university', SLUG, '--confirm', SLUG])
  const regulatorId = psql(`SELECT id FROM regulators WHERE code = '${CODE}'`)
  if (regulatorId) {
    psql(`DELETE FROM framework_templates WHERE regulator_id = '${regulatorId}'`)
    psql(`DELETE FROM regulators WHERE id = '${regulatorId}'`)
    execSync(`docker compose exec -T api rm -rf /data/files/regulators/${regulatorId}`, { cwd: VM })
  }
  psql(`DELETE FROM platform_admins WHERE email = '${OWNER}'`)
}

process.on('uncaughtException', (e) => {
  const message = String(e?.message ?? e)
    .replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>')
    .replace(/(eqms_[a-z]+)=[^\s;]+/g, '$1=<redacted>')
  console.error('FAIL -', message)
  try {
    cleanup()
  } catch {}
  process.exit(1)
})

/** RFC 6238 code for the current 30-second step (HMAC-SHA1, 6 digits) from a base32 secret. */
function totp(secret, offsetSteps = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const char of secret.toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offsetSteps))
  const hmac = createHmac('sha1', key).update(counter).digest()
  const offset = hmac[19] & 0xf
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

function mailFor(email, kind) {
  const out = execSync('docker compose exec -T api tail -60 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  return out.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.to === email && (!kind || m.kind === kind)).at(-1) ?? null
}

async function waitForLink(email, before) {
  for (let i = 0; i < 20; i++) {
    const found = mailFor(email, 'login_link')
    if (found && found.sent_at !== before) return found.body.match(/https:\/\/\S+#token=[A-Za-z0-9_-]+/)[0]
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  fail(`no sign-in link for ${email}`)
}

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

function watch(page) {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/status of (401|402|403|404|405|409|422)/.test(m.text()) && errors.push(m.text()))
  return errors
}

// 0. A throwaway Super Admin. The command prints the authenticator key once (stderr), as for a person setting up
// an app; the database holds it encrypted (O-7), so the check takes it from that output and keeps it in memory.
const added = cli(['add-platform-admin', OWNER, 'Check Owner'])
if (added.status !== 0) fail('add-platform-admin failed')
const secret = /Authenticator key \(shown once\): ([A-Z2-7]{32})/.exec(added.stderr)?.[1] ?? ''
if (!secret) fail('unexpected key format')
if (!psql(`SELECT totp_secret FROM platform_admins WHERE email = '${OWNER}'`).startsWith('enc1:')) {
  fail('the authenticator key is not encrypted at rest')
}

const browser = await chromium.launch()
const console_ = await browser.newContext({ ignoreHTTPSErrors: true })
const page = await console_.newPage()
const consoleErrors = watch(page)

// 1. Console sign-in: email link, then a code. Console pages send anyone else to its sign-in.
await page.goto(`${BASE}/platform/universities`)
await page.waitForURL(`${BASE}/platform/sign-in`)
const before = mailFor(OWNER, 'login_link')?.sent_at
await page.getByLabel('Work email').fill(OWNER)
await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
await page.getByText('Check your email').waitFor()
await page.goto(await waitForLink(OWNER, before))
await page.getByLabel('Authenticator code').waitFor()
if (page.url().includes('token=')) fail('token left in the address bar')
await page.getByLabel('Authenticator code').fill(totp(secret))
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${BASE}/platform/universities`)
await page.getByRole('heading', { name: 'Universities', level: 1 }).waitFor()
await page.getByRole('link', { name: 'Manage Al Noor University (sample)' }).waitFor()
await page.getByRole('link', { name: "Manage Britt's University (sample)" }).waitFor()
step('Super Admin signed in with link and code; universities listed')

// 2. The catalogue: 16 seeded regulators, then a new one with a rule document and a framework version.
await page.getByRole('link', { name: 'Regulators' }).click()
await page.getByRole('link', { name: 'Open Higher Education Commission (HEC)' }).waitFor()
const listed = await page.getByRole('link', { name: /^Open / }).count()
if (listed < 16) fail(`only ${listed} regulators listed`)
await page.getByRole('button', { name: 'Add regulator' }).click()
const add = page.getByRole('dialog')
await add.getByLabel('Code').fill(CODE)
await add.getByLabel('Name').fill(REG_NAME)
await add.getByLabel('Region (country)').fill('Testland')
await add.getByLabel('Official website').fill('https://example.test')
await add.getByRole('button', { name: 'Add regulator' }).click()
await page.getByText(`${REG_NAME} added.`).waitFor()
await page.getByRole('link', { name: `Open ${REG_NAME}` }).click()
await page.getByRole('heading', { name: REG_NAME, level: 1 }).waitFor()
state.regulatorId = page.url().split('/').at(-1)

await page.getByRole('button', { name: 'Upload document' }).click()
const upload = page.getByRole('dialog')
await upload.getByLabel('File').setInputFiles({
  name: 'standards.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'),
})
await upload.getByLabel('Title').fill('Check Standards')
await upload.getByLabel('Edition or date').fill('2026')
await upload.getByRole('button', { name: 'Upload' }).click()
await page.getByText('Check Standards uploaded.').waitFor()
await page.getByText('Current').waitFor()

await page.getByRole('button', { name: 'Import framework version' }).click()
const framework = {
  code: `chk-${RUN}`,
  name: 'Check Framework',
  body: REG_NAME,
  version: '2026',
  criteria: [
    { code: 'C1', standard: 'Governance', title: 'The institution publishes its mission.', weight: 1 },
    { code: 'C2', standard: 'Teaching', title: 'Programmes state their learning outcomes.', weight: 1 },
  ],
}
await page.getByRole('dialog').getByLabel('Framework file (JSON)').setInputFiles({
  name: 'framework.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(framework)),
})
await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click()
await page.getByText('Check Framework 2026 imported with 2 criteria').waitFor()
step('regulator added; rule document uploaded; framework version imported')

// 3. A university with that regulator as primary; its first administrator is invited.
await page.getByRole('link', { name: 'Universities' }).click()
await page.getByRole('button', { name: 'Add university' }).click()
const create = page.getByRole('dialog')
await create.getByLabel('University name').fill(UNI_NAME)
await create.getByLabel('Short name (for links and commands)').fill(SLUG)
await create.getByLabel('Primary regulator').selectOption({ label: `${REG_NAME} (Testland)` })
await create.getByLabel('First administrator’s name').fill('Check Admin')
await create.getByLabel('First administrator’s work email').fill(UNI_ADMIN)
await create.getByRole('button', { name: 'Add university' }).click()
await page.getByText(`${UNI_NAME} added. An invitation went to ${UNI_ADMIN}.`).waitFor()
await page.getByRole('link', { name: `Manage ${UNI_NAME}` }).click()
const toggle = page.getByRole('switch', { name: 'Check Framework 2026 for this university' })
if ((await toggle.getAttribute('aria-checked')) !== 'true') fail('the newest framework version is not switched on')
for (let i = 0; i < 20 && !mailFor(UNI_ADMIN, 'invitation'); i++) await page.waitForTimeout(250)
if (!mailFor(UNI_ADMIN, 'invitation')) fail('no invitation email')
step('university created with its primary regulator; framework on; administrator invited')

// 4. The university sees only what was allocated.
const uni = await browser.newContext({ ignoreHTTPSErrors: true })
const uniPage = await uni.newPage()
const uniErrors = watch(uniPage)
const uniBefore = mailFor(UNI_ADMIN, 'login_link')?.sent_at
await uniPage.goto(`${BASE}/sign-in`)
await uniPage.getByLabel('Work email').fill(UNI_ADMIN)
await uniPage.getByRole('button', { name: 'Email me a sign-in link' }).click()
await uniPage.getByText('Check your email').waitFor()
await uniPage.goto(await waitForLink(UNI_ADMIN, uniBefore))
await uniPage.waitForURL(`${BASE}/dashboard`)
await uniPage.goto(`${BASE}/regulator`)
await uniPage.getByRole('heading', { name: REG_NAME }).waitFor()
await uniPage.getByRole('link', { name: 'info@zircomium.com' }).waitFor()
const mine = (await call(uniPage, '/regulator')).json
if (mine.regulators.length !== 1 || mine.regulators[0].code !== CODE) fail(`university sees ${mine.regulators.map((r) => r.code)}`)
const document = mine.regulators[0].documents[0]
const download = await call(uniPage, `/regulator/documents/${document.id}/file`)
if (download.status !== 200 || !download.text.startsWith('%PDF-')) fail('document download failed')
const hec = psql("SELECT d.id FROM regulator_documents d JOIN regulators r ON r.id = d.regulator_id WHERE r.code = 'pk-hec' LIMIT 1")
if (hec && (await call(uniPage, `/regulator/documents/${hec}/file`)).status !== 404) fail('another regulator’s document is readable')
const frameworks = (await call(uniPage, '/frameworks')).json
if (frameworks.length !== 1 || frameworks[0].code !== framework.code) fail(`frameworks: ${frameworks.map((f) => f.code)}`)
if ((await call(uniPage, '/platform/universities')).status !== 401) fail('university session reached the console API')
const csrf = (await call(uniPage, '/auth/csrf', { method: 'POST' })).json.csrfToken
const importAttempt = await call(uniPage, '/frameworks', {
  method: 'POST',
  headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
  body: JSON.stringify(framework),
})
if (importAttempt.status !== 405) fail(`university import answered ${importAttempt.status}`)
step('university sees only its regulator, downloads its document, has its framework; console API refused')

// 4b. COM-1: a new university starts on Basic. Pro modules answer 402 and their pages say so.
const me = (await call(uniPage, '/auth/me')).json
if (me.plan !== 'basic' || me.features.length !== 0) fail(`new university plan ${me.plan} ${me.features}`)
const kpis = await call(uniPage, '/kpis')
if (kpis.status !== 402 || kpis.json?.error !== 'plan_required') fail(`kpis on basic answered ${kpis.status}`)
await uniPage.goto(`${BASE}/kpis`)
await uniPage.getByTestId('plan-gate').getByText('Not in your plan').waitFor()
step('Basic plan: quality modules refused with plan_required and gated in the page')

// 5. Switching the framework off hides it; adding HEC as an extra shows two regulators.
await toggle.click()
await page.getByText('Check Framework 2026 switched off.').waitFor()
if ((await call(uniPage, '/frameworks')).json.length !== 0) fail('switched-off framework still visible')
await page.getByRole('checkbox', { name: /Higher Education Commission \(HEC\)/ }).click()
await page.getByRole('button', { name: 'Save regulators' }).click()
await page.getByText('The Basic plan has one regulator.', { exact: false }).waitFor()
await page.getByLabel('Plan', { exact: true }).selectOption('pro')
await page.getByLabel('Renews on (optional)').fill('2027-08-31')
await page.getByRole('button', { name: 'Save plan' }).click()
await page.getByText('Plan saved.').waitFor()
if ((await call(uniPage, '/kpis')).status !== 200) fail('kpis still refused on pro')
await page.getByRole('button', { name: 'Save regulators' }).click()
await page.getByText('Regulators saved.').waitFor()
const both = (await call(uniPage, '/regulator')).json
if (both.regulators.map((r) => r.code).sort().join() !== [CODE, 'pk-hec'].sort().join()) fail(`after extra: ${both.regulators.map((r) => r.code)}`)
step('framework switched off disappears; extras refused on Basic; on Pro the extra regulator appears')

// 5b. COM-1 invoices: a draft stays in the console; sending emails the administrator; paid closes it.
await page.getByRole('button', { name: 'New invoice' }).click()
const invoiceForm = page.getByRole('dialog')
await invoiceForm.getByLabel('Period from').fill('2027-01-01')
await invoiceForm.getByLabel('Period to').fill('2027-12-31')
await invoiceForm.getByLabel('Amount').fill('4800')
await invoiceForm.getByLabel('Currency').selectOption('PKR')
await invoiceForm.getByRole('button', { name: 'Save draft' }).click()
const draftToast = await page.getByText(/^Invoice INV-\d{6} saved as a draft\.$/).textContent()
const number = draftToast.match(/INV-\d{6}/)[0]
if ((await call(uniPage, '/plan')).json.invoices.length !== 0) fail('the university sees a draft invoice')
await page.getByRole('button', { name: 'Send', exact: true }).click()
await page.getByText(`Invoice ${number} sent.`).waitFor()
for (let i = 0; i < 20 && !mailFor(UNI_ADMIN, 'invoice'); i++) await page.waitForTimeout(250)
if (!mailFor(UNI_ADMIN, 'invoice')?.subject.includes(number)) fail('no invoice email')
await uniPage.goto(`${BASE}/admin?tab=plan`)
await uniPage.getByRole('cell', { name: number, exact: true }).waitFor()
await page.getByRole('button', { name: 'Mark paid' }).click()
await page.getByRole('dialog').getByRole('button', { name: 'Mark paid' }).click()
await page.getByText(`Invoice ${number} marked paid.`).waitFor()
const mine2 = (await call(uniPage, '/plan')).json
if (mine2.plan !== 'pro' || mine2.invoices[0]?.status !== 'paid') fail(`plan page: ${mine2.plan} ${mine2.invoices[0]?.status}`)
step(`invoice ${number}: draft hidden, sent by email, shown in Administration, marked paid`)

// 6. The university's audit log and the console's activity record what happened.
const audit = psql(
  `SELECT string_agg(DISTINCT action, ',' ORDER BY action) FROM audit_log a JOIN universities u ON u.id = a.university_id WHERE u.slug = '${SLUG}'`,
)
for (const action of [
  'frameworkActivated',
  'frameworkDeactivated',
  'regulatorAllocated',
  'universityCreated',
  'planChanged',
  'invoiceCreated',
  'invoiceSent',
  'invoicePaid',
]) {
  if (!audit.split(',').includes(action)) fail(`audit lacks ${action}: ${audit}`)
}
await page.getByRole('link', { name: 'Activity' }).click()
await page.getByRole('cell', { name: 'Added regulator' }).first().waitFor()
await page.getByRole('cell', { name: 'Signed in' }).first().waitFor()
step('audit log and console activity record the changes')

// 7. Signing out ends the console session.
await page.getByRole('button', { name: 'Sign out' }).click()
await page.waitForURL(`${BASE}/platform/sign-in`)
if ((await call(page, '/platform/universities')).status !== 401) fail('console session survived sign-out')
step('signed out')

const errors = [...consoleErrors, ...uniErrors]
if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
await browser.close()
cleanup()
if (psql(`SELECT count(*) FROM universities WHERE slug = '${SLUG}'`) !== '0') fail('cleanup left the university')
step('cleaned up')
