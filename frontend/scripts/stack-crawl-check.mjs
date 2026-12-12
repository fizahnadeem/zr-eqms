// Stack crawl: signs in as each stack user (outbox notifier) and opens every screen, in English and Arabic.
// Fails on uncaught page errors, console errors, API responses of 400 and over, error boundaries, and
// request loops (the same API path called more than LOOP_LIMIT times while one screen is open).
// Run from frontend/, stack running: node scripts/stack-crawl-check.mjs [--shots DIR]
// Phase 11, slice 8: --walkthrough [slugs] crawls as every role seeded by `app.cli seed-walkthrough` in the given
// demo universities (default demo, the enterprise plan, and demo-ksa, basic), signing in with the local quick
// sign-in (DEV_SIGN_IN=true), as a tester would.
// Tokens and email bodies are never printed.
import './localhost-dns.mjs'
import { chromium } from '@playwright/test'
import { execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const VM = new URL('../../deploy/vm/', import.meta.url)
const shotsAt = process.argv.indexOf('--shots')
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const LOOP_LIMIT = 6
const SETTLE_MS = 2500

const walkAt = process.argv.indexOf('--walkthrough')
const WALK = walkAt > 0 ? (process.argv[walkAt + 1]?.startsWith('demo') ? process.argv[walkAt + 1] : 'demo,demo-ksa').split(',') : null
const WALK_ROLES = [
  ['admin', 'universityAdmin'],
  ['qa', 'qaDirector'],
  ['dean', 'dean'],
  ['coordinator', 'programCoordinator'],
  ['faculty', 'faculty'],
  ['reviewer', 'externalReviewer'],
]
const USERS = WALK
  ? WALK.flatMap((slug) => WALK_ROLES.map(([key, role]) => ({ email: `${key}@${slug}.example.edu`, role, label: `${slug}/${role}` })))
  : [
      { email: 'stack.qa@example.edu', role: 'qaDirector' },
      { email: 'stack.admin@example.edu', role: 'universityAdmin' },
      { email: 'stack.faculty@example.edu', role: 'faculty' },
    ]
const ROUTES = [
  '/dashboard', '/accreditation', '/evidence', '/outcomes', '/academics', '/course-files', '/surveys', '/kpis',
  '/audits', '/governance', '/reports', '/vendors', '/admin', '/settings',
]
const redact = (s) => String(s).replace(/token=[A-Za-z0-9_-]+/g, 'token=<redacted>')

/** The newest sign-in link in the outbox for this address. */
function linkFor(email) {
  const out = execSync('docker compose exec -T api tail -40 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  const lines = out.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.to === email && m.kind === 'login_link')
  const match = lines.at(-1)?.body.match(/https:\/\/[^\s"<]+\/sign-in\/verify#token=[A-Za-z0-9_-]+/)
  if (!match) throw new Error(`no sign-in link for ${email}`)
  return { link: match[0], sentAt: lines.at(-1).sent_at }
}

const problems = []
const report = (user, where, what) => {
  problems.push(`${user} ${where}: ${redact(what)}`)
  console.log(`FAIL - ${user} ${where}: ${redact(what)}`)
}

const browser = await chromium.launch()
for (const user of USERS) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await context.newPage()
  let where = 'sign-in'
  let calls = new Map()
  page.on('pageerror', (e) => report(user.label ?? user.role, where, `pageerror ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') report(user.label ?? user.role, where, `console ${m.text()}`)
  })
  page.on('response', (r) => {
    const url = new URL(r.url())
    if (!url.pathname.startsWith('/api/')) return
    const key = `${r.request().method()} ${url.pathname}`
    calls.set(key, (calls.get(key) ?? 0) + 1)
    if (r.status() >= 400) report(user.label ?? user.role, where, `${key} -> ${r.status()}`)
  })

  if (WALK) {
    // The quick sign-in list on the sign-in page, as a tester uses it (DEV_SIGN_IN=true).
    const signedIn = await page.request.post(`${BASE}/api/v1/auth/dev-sign-in`, { data: { email: user.email } })
    if (!signedIn.ok()) throw new Error(`quick sign-in refused for ${user.email}: ${signedIn.status()}`)
    await page.goto(`${BASE}/dashboard`)
  } else {
    const before = (() => {
      try {
        return linkFor(user.email).sentAt
      } catch {
        return null
      }
    })()
    await page.goto(`${BASE}/sign-in`)
    await page.getByLabel('Work email').fill(user.email)
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await page.getByText(/expires after 15 minutes/).waitFor()
    let link = null
    for (let i = 0; i < 20 && !link; i++) {
      await page.waitForTimeout(250)
      const found = linkFor(user.email)
      if (found.sentAt !== before) link = found.link
    }
    if (!link) throw new Error(`no new link for ${user.email}`)
    await page.goto(link)
  }
  await page.waitForURL(`${BASE}/dashboard`)
  console.log(`ok - ${user.label ?? user.role} signed in`)

  for (const lang of ['en', 'ar']) {
    if (lang === 'ar') {
      await context.addCookies([{ name: 'eqms-locale', value: 'ar', url: BASE }])
    }
    for (const route of ROUTES) {
      where = `${route} (${lang})`
      calls = new Map()
      const response = await page.goto(`${BASE}${route}`)
      if (!response || response.status() >= 400) report(user.label ?? user.role, where, `document ${response?.status()}`)
      await page.waitForTimeout(SETTLE_MS)
      if (await page.getByText(/Something went wrong|حدث خطأ/).count()) report(user.label ?? user.role, where, 'error boundary shown')
      if ((await page.getByRole('heading', { level: 1 }).count()) !== 1) report(user.label ?? user.role, where, 'not exactly one h1')
      const dir = await page.locator('html').getAttribute('dir')
      if (dir !== (lang === 'ar' ? 'rtl' : 'ltr')) report(user.label ?? user.role, where, `dir=${dir}`)
      for (const [key, n] of calls) if (n > LOOP_LIMIT) report(user.label ?? user.role, where, `request loop: ${key} x${n}`)
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${(user.label ?? user.role).replace('/', '-')}-${lang}${route.replaceAll('/', '_')}.png`, fullPage: true })
    }
    console.log(`ok - ${user.label ?? user.role} crawled ${ROUTES.length} screens (${lang})`)
  }

  await context.clearCookies({ name: 'eqms-locale' })
  // Signed in, the profile is the account's: read-only, with no Save that would store nothing.
  where = '/settings profile'
  await page.goto(`${BASE}/settings`)
  if ((await page.getByLabel('Full name').getAttribute('readonly')) === null) report(user.label ?? user.role, where, 'name is editable')
  if (await page.getByRole('button', { name: 'Save changes' }).count()) report(user.label ?? user.role, where, 'Save shown for account details')

  // Into a framework and a criterion, the deepest live screens, and what each role may do there.
  where = 'accreditation drill-down'
  calls = new Map()
  await page.goto(`${BASE}/accreditation`)
  const framework = page.locator('a[href^="/accreditation/"]').first()
  const none = page.getByText(/^No frameworks yet/)
  await framework.or(none).first().waitFor()
  if (!(await framework.count())) {
    // A university whose regulators have no framework version yet (the UK demo): nothing to drill into.
    console.log(`ok - ${user.label ?? user.role} has no framework yet; the empty state is shown`)
    await context.close()
    continue
  }
  await framework.click()
  await page.waitForURL(/\/accreditation\/[0-9a-f-]{36}$/)
  const criterionLink = page.locator(`a[href^="${new URL(page.url()).pathname}/"]`).first()
  await criterionLink.waitFor()
  await criterionLink.click()
  await page.waitForURL(/\/accreditation\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/)
  await page.waitForTimeout(SETTLE_MS)
  // The evaluate button needs the Review right and AI in the university's plan (Basic has none).
  const me = await (await page.request.get(`${BASE}/api/v1/auth/me`)).json()
  const reviewer = ['qaDirector', 'dean', 'programCoordinator'].includes(user.role) && (me.features ?? []).includes('ai')
  const evaluateButtons = await page.getByRole('button', { name: /Evaluate with AI|Evaluate again/ }).count()
  if (reviewer !== evaluateButtons > 0) report(user.label ?? user.role, where, `evaluate button shown=${evaluateButtons > 0}, reviewer=${reviewer}`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${(user.label ?? user.role).replace('/', '-')}-drill.png`, fullPage: true })
  for (const [key, n] of calls) if (n > LOOP_LIMIT) report(user.label ?? user.role, where, `request loop: ${key} x${n}`)
  console.log(`ok - ${user.label ?? user.role} drill-down reached a criterion; evaluate button ${evaluateButtons ? 'shown' : 'hidden'}`)

  await context.close()
}
// Two tabs, one browser: tab A shows the QA Director; tab B signs in as Faculty. Tab A must notice on focus.
if (!WALK) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const signIn = async (page, email) => {
    const before = (() => {
      try {
        return linkFor(email).sentAt
      } catch {
        return null
      }
    })()
    await page.goto(`${BASE}/sign-in`)
    await page.getByLabel('Work email').fill(email)
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await page.getByText(/expires after 15 minutes/).waitFor()
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(250)
      const found = linkFor(email)
      if (found.sentAt !== before) {
        await page.goto(found.link)
        await page.waitForURL(`${BASE}/dashboard`)
        return
      }
    }
    throw new Error(`no new link for ${email}`)
  }
  const tabA = await context.newPage()
  await signIn(tabA, 'stack.qa@example.edu')
  await tabA.goto(`${BASE}/admin`)
  await tabA.getByRole('tab', { name: 'Users' }).waitFor()
  const tabB = await context.newPage()
  await signIn(tabB, 'stack.faculty@example.edu')
  await tabA.bringToFront()
  await tabA.evaluate(() => window.dispatchEvent(new Event('focus')))
  try {
    await tabA.getByRole('button', { name: 'Account: Stack Faculty' }).waitFor({ timeout: 8000 })
    console.log('ok - a stale tab reloads as the newly signed-in person')
  } catch {
    report('cross-tab', '/admin', 'stale tab still shows the previous person')
  }
  await context.close()
}

await browser.close()
console.log(problems.length ? `\n${problems.length} problem(s)` : '\nall clean')
process.exit(problems.length ? 1 : 0)
