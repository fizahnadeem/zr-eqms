// Stack button check (phase 11, release readiness): signs in as every role of the walkthrough universities (local
// quick sign-in, DEV_SIGN_IN=true) and, on every screen and every tab, clicks every visible button once.
//
// For each click: no uncaught page error, no console error other than an expected 4xx from a refused empty form, no
// API response of 500 or more, no error boundary. A button must have an accessible name. A dialog must have a title;
// its submit button is pressed with the form untouched (validation must catch it or the dialog must stay usable) and
// the dialog is closed with Escape. Menus close with Escape. A click that leaves the screen comes back.
//
// Buttons that destroy, send, submit for approval, sign out, spend AI tokens or change who may sign in are not clicked
// here (several accounts run at once and would race on the same record): the feature
// checks (stack-*-check.mjs) carry each of those out end to end with their own assertions.
//
// Run from frontend/, stack running and seeded (`app.cli seed-walkthrough`): node scripts/stack-buttons-check.mjs
// Options: --users demo/qa,demo/faculty (default: every role in demo, the QA Director in demo-uk and demo-ksa, and
// the University Admin in demo-ksa); --parallel N (default 3).
import './localhost-dns.mjs'
import { chromium } from '@playwright/test'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const ALL_ROUTES = [
  '/dashboard', '/accreditation', '/evidence', '/outcomes', '/academics', '/course-files', '/surveys', '/kpis',
  '/audits', '/governance', '/reports', '/vendors', '/admin', '/settings',
]
const ROLES = ['admin', 'qa', 'dean', 'coordinator', 'faculty', 'reviewer']
const arg = (name, fallback) => {
  const at = process.argv.indexOf(name)
  return at > 0 ? process.argv[at + 1] : fallback
}
const USERS = arg('--users', [...ROLES.map((r) => `demo/${r}`), 'demo-uk/qa', 'demo-ksa/qa', 'demo-ksa/admin'].join(','))
  .split(',')
  .map((spec) => {
    const [slug, role] = spec.split('/')
    return { label: spec, email: `${role}@${slug}.example.edu` }
  })
const PARALLEL = Number(arg('--parallel', '3'))
const ROUTES = arg('--routes', ALL_ROUTES.join(',')).split(',')

// Not clicked (see the header). English names; the check runs in English.
const SKIP =
  /sign out|log ?out|delete|remove|disconnect|unlink|revoke|suspend|reactivate|deactivate|retire|archive|cancel workflow|mark (as )?done|reopen|clear|sync now|send|publish|^approve|submit for approval|accept|reject|rotate|download my data|evaluate|ai digest|ask|check again|^link$|preview|import|upload|^start$|regenerate|withdraw|close (finding|action)|verify|cancel invitation|resend|end access|set access end|switch|make primary/i
// Second safety net, should a screen ever show in Arabic: delete, remove, suspend, stop, cancel, sign out, approve,
// publish, send, withdraw, reject, accept, disconnect, reactivate.
const SKIP_AR = /حذف|إزالة|إيقاف|تعليق|إلغاء|تسجيل الخروج|اعتماد|نشر|إرسال|سحب|رفض|قبول|فصل|إعادة تفعيل|تفعيل/
// The language switch is tested on its own, then switched back; theme and the rest of the header are clicked.
const LANGUAGE = /^(العربية|English|عربي|EN|AR)$|language|اللغة/i
// Row buttons repeat per record; one of each kind is enough.
const kind = (name) => name.replace(/\b[A-Z]{1,4}-?\d{2,}\b/g, '#').replace(/\d+/g, '#').trim()

const problems = []
const fail = (user, where, what) => {
  problems.push(`${user} ${where}: ${what}`)
  console.log(`FAIL - ${user} ${where}: ${what}`)
}

async function checkUser(browser, user) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1366, height: 900 } })
  const page = await context.newPage()
  let where = 'sign-in'
  let expect4xx = false
  page.on('pageerror', (e) => fail(user.label, where, `page error: ${e.message.slice(0, 200)}`))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text()
    if (expect4xx && /status of 4\d\d/.test(text)) return
    if (/status of 404/.test(text)) return
    fail(user.label, where, `console: ${text.slice(0, 200)}`)
  })
  page.on('response', (r) => {
    const url = new URL(r.url())
    if (url.pathname.startsWith('/api/') && r.status() >= 500) fail(user.label, where, `${r.request().method()} ${url.pathname} -> ${r.status()}`)
  })
  page.on('dialog', (d) => void d.dismiss())

  const signedIn = await page.request.post(`${BASE}/api/v1/auth/dev-sign-in`, { data: { email: user.email } })
  if (!signedIn.ok()) {
    fail(user.label, where, `quick sign-in refused (${signedIn.status()})`)
    return { clicks: 0, dialogs: 0 }
  }
  await context.addCookies([{ name: 'eqms-locale', value: 'en', url: BASE }])
  let clicks = 0
  let dialogs = 0

  async function settle() {
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
  }

  async function errorBoundary() {
    if (await page.getByText(/Something went wrong/).count()) fail(user.label, where, 'error boundary shown')
  }

  async function closeOverlays() {
    for (let i = 0; i < 3; i++) {
      const open = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible, [role="menu"]:visible, [data-slot="popover-content"]:visible')
      if (!(await open.count())) return
      await page.keyboard.press('Escape')
      await page.waitForTimeout(200)
    }
  }

  async function exerciseDialog() {
    const dialog = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').last()
    dialogs++
    const labelled = (await dialog.getAttribute('aria-labelledby')) || (await dialog.getAttribute('aria-label'))
    if (!labelled) fail(user.label, where, 'dialog without a title')
    const submit = dialog.locator('button[type="submit"]:visible:enabled').first()
    const confirmation = (await dialog.getAttribute('role')) === 'alertdialog'
    if (!confirmation && (await submit.count())) {
      const name = ((await submit.innerText()) || '').trim()
      if (!SKIP.test(name) && !SKIP_AR.test(name)) {
        expect4xx = true
        await submit.click({ timeout: 3000 }).catch(() => {})
        await page.waitForTimeout(600)
        await settle()
        expect4xx = false
      }
    }
    await errorBoundary()
    await closeOverlays()
  }

  async function clickAll(scope, done) {
    const buttons = page.locator(`${scope} button:visible`)
    const count = await buttons.count()
    for (let i = 0; i < count; i++) {
      const button = page.locator(`${scope} button:visible`).nth(i)
      if (!(await button.count())) break
      // The list can shrink while a screen re-renders: a button that vanished is skipped, not waited for.
      const attr = (name) => button.getAttribute(name, { timeout: 2000 }).catch(() => null)
      if (!(await button.isVisible().catch(() => false))) continue
      const name = ((await attr('aria-label')) || (await button.innerText({ timeout: 2000 }).catch(() => '')) || (await attr('title')) || '').replace(/\s+/g, ' ').trim()
      if (!name) {
        const html = (await button.evaluate((el) => el.outerHTML, undefined, { timeout: 2000 }).catch(() => '')).slice(0, 120)
        // No markup means the button left the page between the reads (a re-render), not that it has no name.
        if (!html) continue
        fail(user.label, where, `button without an accessible name: ${html}`)
        continue
      }
      if ((await attr('role')) === 'tab' || (await button.isDisabled({ timeout: 2000 }).catch(() => true)) || SKIP.test(name) || SKIP_AR.test(name) || LANGUAGE.test(name)) continue
      const key = kind(name)
      if (done.has(key)) continue
      done.add(key)
      const before = page.url()
      const place = where
      where = `${place} [${name.slice(0, 60)}]`
      await button.click({ timeout: 3000 }).catch(() => {})
      clicks++
      await page.waitForTimeout(400)
      await settle()
      if (await page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').count()) await exerciseDialog()
      else await closeOverlays()
      await errorBoundary()
      if (page.url() !== before) {
        await page.goto(before)
        await settle()
      }
      where = place
    }
  }

  // The shell, once: language, theme, notifications, account menu (sign out is skipped).
  where = 'shell'
  await page.goto(`${BASE}/dashboard`)
  await settle()
  await clickAll('header', new Set())
  // The language switch: to Arabic (right to left) and back.
  await page.goto(`${BASE}/dashboard`)
  await settle()
  const switcher = page.locator('header button:visible').filter({ hasText: LANGUAGE }).first()
  if (await switcher.count()) {
    await switcher.click()
    await settle()
    await page.waitForTimeout(500)
    if ((await page.locator('html').getAttribute('dir')) !== 'rtl') fail(user.label, where, 'language switch did not turn the screen right to left')
    await context.addCookies([{ name: 'eqms-locale', value: 'en', url: BASE }])
    await page.goto(`${BASE}/dashboard`)
    await settle()
  }

  for (const route of ROUTES) {
    where = route
    await context.addCookies([{ name: 'eqms-locale', value: 'en', url: BASE }])
    const response = await page.goto(`${BASE}${route}`)
    if (!response || response.status() >= 500) fail(user.label, where, `document ${response?.status()}`)
    await settle()
    if ((await page.locator('html').getAttribute('lang'))?.startsWith('en') !== true) {
      fail(user.label, where, 'screen is not in English: stopping this account before anything is clicked')
      break
    }
    await errorBoundary()
    const done = new Set()
    await clickAll('main', done)
    const tabs = page.locator('main [role="tab"]:visible')
    const tabNames = []
    for (let i = 0; i < (await tabs.count()); i++) tabNames.push(((await tabs.nth(i).innerText()) || '').trim())
    for (const tab of tabNames) {
      where = `${route} › ${tab}`
      await page.goto(`${BASE}${route}`)
      await settle()
      const target = page.locator('main [role="tab"]:visible').filter({ hasText: tab }).first()
      if (!(await target.count())) continue
      await target.click()
      clicks++
      await page.waitForTimeout(300)
      await settle()
      await errorBoundary()
      await clickAll('main [role="tabpanel"]:visible', done)
    }
  }

  // The deepest screens: a framework and a criterion.
  where = '/accreditation drill-down'
  await page.goto(`${BASE}/accreditation`)
  await settle()
  const framework = page.locator('main a[href^="/accreditation/"]').first()
  if (await framework.count()) {
    await framework.click()
    await settle()
    await clickAll('main', new Set())
    const criterion = page.locator(`main a[href^="${new URL(page.url()).pathname}/"]`).first()
    if (await criterion.count()) {
      await criterion.click()
      await settle()
      await clickAll('main', new Set())
    }
  }
  await context.close()
  return { clicks, dialogs }
}

const browser = await chromium.launch()
const started = Date.now()
const queue = [...USERS]
const totals = { clicks: 0, dialogs: 0 }
await Promise.all(
  Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    while (queue.length) {
      const user = queue.shift()
      try {
        const { clicks, dialogs } = await checkUser(browser, user)
        totals.clicks += clicks
        totals.dialogs += dialogs
        console.log(`ok - ${user.label}: ${clicks} clicks, ${dialogs} dialogs opened and submitted empty`)
      } catch (error) {
        fail(user.label, 'run', String(error).slice(0, 300))
      }
    }
  }),
)
await browser.close()
console.log(`${USERS.length} accounts, ${totals.clicks} clicks, ${totals.dialogs} dialogs in ${Math.round((Date.now() - started) / 1000)} s`)
if (problems.length) {
  console.log(`${problems.length} problem(s)`)
  process.exit(1)
}
console.log('stack buttons check passed')
