// Stack security check (phase 11, release readiness): attacks the running stack the way an outsider, a low-right
// insider and another university would. Run from frontend/, stack running and seeded (walkthrough accounts):
//   node scripts/stack-security-check.mjs
// Sections:
//  1. Headers and CORS on pages and the API.
//  2. Signed out: every API route that is not public answers 401.
//  3. Least right: the External Reviewer (no rights) sends every write with unknown ids; it must be refused (403, or
//     402 for a plan feature) before any lookup. Self-service routes are listed and expected separately.
//  4. A university session is never accepted by the Super Admin console.
//  5. Another university: everything the demo QA Director can read (ids harvested from the API) is read again as
//     the UK university's QA Director; nothing may come back. Writes with those ids must not succeed either.
//  6. CSRF, cookie flags, sign-out ends the session, forged cookies.
//  7. Injection: SQL and template strings in query strings and bodies cause no 5xx; stored script in a saved report
//     name never runs in the browser (the report is deleted again).
//  8. Server-side request forgery: Moodle addresses pointing inside are refused.
//  9. Host header: a forged host never ends up in a sign-in link. Open redirects in SSO start.
// 10. Errors never leak stack traces or SQL.
// 11. Rate limiting on sign-in links; the 429 says when to try again (Retry-After: the 15-minute window).
// 12. Local-only and new rights (QA and security review): Caddy is published on the loopback address only, quick
//     sign-in refuses a caller that is not local (checked inside the API container, past the BFF), and Faculty may
//     not link a course to Moodle (the Review right is needed).
// Writes are limited to: unknown ids (nothing to change), refused attempts, and one saved report that is deleted.
import './localhost-dns.mjs'
import { execSync } from 'node:child_process'
import { chromium } from '@playwright/test'

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0' // Caddy's local certificate
const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const API = `${BASE}/api/v1`
const VM = new URL('../../deploy/vm/', import.meta.url)
// The route table comes from the running API itself, so a new route is attacked without editing this file.
const ROUTE_TABLE = `
import json
from fastapi.routing import APIRoute
from app.main import create_app
from app.core.config import get_settings
def walk(es):
    for e in es:
        if isinstance(e, APIRoute): yield e
        elif hasattr(e, 'original_router'): yield from walk(e.original_router.routes)
print(json.dumps([{'method': m, 'path': r.path} for r in walk(create_app(get_settings()).routes) for m in sorted(r.methods - {'HEAD', 'OPTIONS'})]))
`
const ROUTES = JSON.parse(execSync('docker compose exec -T api python -', { cwd: VM, input: ROUTE_TABLE }).toString())
const ZERO = '00000000-0000-4000-8000-000000000000'
const failures = []
let checks = 0
const fail = (what) => {
  failures.push(what)
  console.log(`FAIL - ${what}`)
}
const ok = (what) => {
  checks++
  if (process.env.VERBOSE) console.log(`ok - ${what}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const PUBLIC = new Set([
  'GET /health', 'GET /v1/status', 'POST /v1/auth/link', 'POST /v1/auth/verify', 'GET /v1/auth/dev-sign-in',
  'POST /v1/auth/dev-sign-in', 'GET /v1/public/surveys/{token}', 'POST /v1/public/surveys/{token}/responses',
  'GET /v1/public/transparency/{slug}', 'POST /v1/auth/sso/discover', 'GET /v1/auth/sso/start',
  'GET /v1/auth/sso/callback', 'POST /v1/platform/auth/link', 'POST /v1/platform/auth/verify',
])
// Writes every signed-in person may make about themselves.
const SELF = new Set([
  'POST /v1/auth/csrf', 'POST /v1/auth/logout', 'POST /v1/me/deletion', 'POST /v1/me/export',
  'PUT /v1/me/notification-preferences', 'PUT /v1/faculty/me', 'POST /v1/assistant/ask', 'POST /v1/assistant/draft',
  'POST /v1/exports/{dataset}',
])
// Writes decided per record rather than by role: refused on the record (403) once it is found.
const OBJECT_LEVEL = new Map([
  ['PATCH /v1/governance/actions/{action_id}', "the action's linked owner may mark it done without the Edit right"],
  ['POST /v1/governance/workflows/runs/{run_id}/decision', "the step's role decides (403 not_your_step), never the starter, only with the record in scope (404 not_found)"],
  ['POST /v1/governance/workflows/runs/{run_id}/cancel', 'the person who started it, or the Administer right'],
])
const ID_PARAM = (name) => (name === 'code' ? 'EV-99999' : name === 'name' ? 'Nowhere-9999' : name === 'key' ? 'nothing' : name === 'dataset' ? 'nothing' : name === 'token' ? 'x'.repeat(40) : name === 'slug' ? 'nowhere-9999' : ZERO)
const fill = (path, value = ID_PARAM) => path.replace(/{(\w+)}/g, (_, name) => encodeURIComponent(typeof value === 'function' ? value(name) : value[name]))

async function call(path, { as, method = 'GET', json, body, headers = {}, csrf = true, redirect = 'manual', raw = false } = {}) {
  const h = { ...headers }
  if (as) h.cookie = as.cookie
  if (as && csrf && method !== 'GET') h['x-csrf-token'] = as.csrf
  if (json !== undefined) h['content-type'] = 'application/json'
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(raw ? path : `${API}${path.replace(/^\/v1/, '')}`, { method, headers: h, redirect, body: body ?? (json !== undefined ? JSON.stringify(json) : undefined) })
    const text = await res.text()
    // Every 429 carries Retry-After in seconds (the limit's window). Short waits are waited out; a window of
    // minutes (sign-in 900 s, assistant 3600 s) is not, and the 429 is returned to the caller.
    const wait = Number(res.headers.get('retry-after') ?? 3)
    if (res.status === 429 && attempt < 8 && !headers['x-expect-429'] && wait <= 10) {
      await sleep(wait * 1000 + 250)
      continue
    }
    let data = text
    try {
      data = JSON.parse(text)
    } catch {}
    return { status: res.status, headers: res.headers, text, data }
  }
}

async function signIn(email) {
  const res = await fetch(`${API}/auth/dev-sign-in`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) })
  if (res.status !== 200) throw new Error(`quick sign-in refused for ${email}: ${res.status}`)
  const cookies = res.headers.getSetCookie()
  return { email, cookies, cookie: cookies.map((c) => c.split(';')[0]).join('; '), csrf: (await res.json()).csrfToken }
}

const LEAK = /Traceback|File "\/|sqlalchemy|asyncpg|psycopg|SELECT .* FROM|syntax error at|\bat [\w.]+ \(.*:\d+:\d+\)|node_modules/i
function noLeak(where, res) {
  if (res.status >= 500) fail(`${where}: server error ${res.status}`)
  else if (LEAK.test(res.text)) fail(`${where}: answer exposes internals: ${res.text.slice(0, 120)}`)
  else ok(where)
}

const qa = await signIn('qa@demo.example.edu')
const reviewer = await signIn('reviewer@demo.example.edu')
const other = await signIn('qa@demo-uk.example.edu')
const faculty = await signIn('faculty@demo.example.edu')

// 1. Headers and CORS
{
  const page = await fetch(`${BASE}/sign-in`)
  const apiRes = await fetch(`${API}/status`)
  for (const [where, res] of [['page /sign-in', page], ['API /status', apiRes]]) {
    const h = res.headers
    const want = {
      'strict-transport-security': /max-age=\d{7,}/,
      'x-content-type-options': /nosniff/,
      'referrer-policy': /strict-origin|no-referrer|same-origin/,
      'cross-origin-opener-policy': /same-origin/,
      'cross-origin-resource-policy': /same-origin/,
      'content-security-policy': /frame-ancestors 'none'/,
    }
    for (const [name, pattern] of Object.entries(want)) {
      if (!pattern.test(h.get(name) ?? '')) fail(`${where}: header ${name} missing or weak (${h.get(name)})`)
      else ok(`${where} ${name}`)
    }
    if (h.get('server') && /\d/.test(h.get('server'))) fail(`${where}: server header shows a version (${h.get('server')})`)
    if (h.get('x-powered-by')) fail(`${where}: x-powered-by header present (${h.get('x-powered-by')})`)
  }
  const csp = page.headers.get('content-security-policy') ?? ''
  for (const directive of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", 'base-uri', "worker-src 'self'", "form-action 'self'"]) {
    if (!csp.includes(directive.split(' ')[0])) fail(`page CSP lacks ${directive}`)
    else ok(`CSP ${directive}`)
  }
  const robots = await fetch(`${BASE}/robots.txt`)
  if (!/default-src 'none'/.test(robots.headers.get('content-security-policy') ?? '')) fail('files and 404s are served without a content security policy')
  if (/script-src[^;]*'unsafe-inline'(?![^;]*'nonce-)/.test(csp) || /script-src[^;]*'unsafe-eval'/.test(csp)) fail(`page CSP allows inline or eval scripts: ${csp}`)
  const cors = await call('/v1/auth/me', { as: qa, headers: { origin: 'https://evil.example' } })
  if (cors.headers.get('access-control-allow-origin')) fail(`API answers a foreign origin with CORS: ${cors.headers.get('access-control-allow-origin')}`)
  else ok('no CORS for foreign origins')
  const pre = await call('/v1/evidence', { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'DELETE' } })
  if (pre.headers.get('access-control-allow-origin')) fail('preflight from a foreign origin is allowed')
  else ok('preflight refused')
  console.log('1. headers and CORS done')
}

// 2. Signed out
for (const { method, path } of ROUTES) {
  if (PUBLIC.has(`${method} ${path}`) || path === '/health') continue
  const res = await call(fill(path), { method, json: method === 'GET' || method === 'DELETE' ? undefined : {} })
  if (res.status !== 401) fail(`signed out ${method} ${path}: expected 401, got ${res.status}`)
  else ok(`signed out ${method} ${path}`)
}
console.log('2. signed-out sweep done')

// 3. Least right: External Reviewer
const reviewerAllowed = []
for (const { method, path } of ROUTES) {
  if (method === 'GET' || path.startsWith('/v1/platform/') || PUBLIC.has(`${method} ${path}`)) continue
  if (SELF.has(`${method} ${path}`) || OBJECT_LEVEL.has(`${method} ${path}`)) continue
  const res = await call(fill(path), { as: reviewer, method, json: method === 'DELETE' ? undefined : {} })
  if (res.status === 403 || res.status === 402) ok(`reviewer ${method} ${path}`)
  else reviewerAllowed.push(`${method} ${path} -> ${res.status} ${res.text.slice(0, 80)}`)
}
for (const line of reviewerAllowed) fail(`External Reviewer (no rights) not refused first: ${line}`)
console.log('3. least-right sweep done')

// 4. University session against the console
for (const { method, path } of ROUTES.filter((r) => r.path.startsWith('/v1/platform/') && !PUBLIC.has(`${r.method} ${r.path}`))) {
  const res = await call(fill(path), { as: qa, method, json: method === 'GET' || method === 'DELETE' ? undefined : {} })
  if (res.status !== 401 && res.status !== 403) fail(`console ${method} ${path} with a university session: ${res.status}`)
  else ok(`console ${method} ${path}`)
}
console.log('4. console separation done')

// 5. Another university: ids one university can read (harvested from its own answers) are replayed by the other.
const gets = ROUTES.filter((r) => r.method === 'GET' && !r.path.startsWith('/v1/platform/') && !PUBLIC.has(`GET ${r.path}`))
async function isolation(home, intruder, label) {
  const pools = new Map() // param name -> Set of values
  const add = (param, value) => {
    if (typeof value !== 'string' || !value) return
    if (!pools.has(param)) pools.set(param, new Set())
    pools.get(param).add(value)
  }
  const singular = (word) => word.replace(/-/g, '_').replace(/ies$/, 'y').replace(/s$/, '')
  function harvest(path, data, listParam) {
    const walk = (node, owner) => {
      if (Array.isArray(node)) return node.forEach((n) => walk(n, owner))
      if (!node || typeof node !== 'object') return
      for (const [key, value] of Object.entries(node)) {
        const snake = key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
        if (key === 'id' && owner) add(`${owner}_id`, value)
        else if (snake.endsWith('_id')) add(snake, value)
        if (key === 'code' && owner === 'evidence') add('code', value)
        if (key === 'slug') add('slug', value)
        if (key === 'token') add('token', value)
        if (key === 'key') add('key', value)
        if (key === 'name' && owner === 'term') add('name', value)
        if (value && typeof value === 'object') walk(value, Array.isArray(value) ? singular(key) : snake)
      }
    }
    walk(data, listParam)
  }
  const OWNER = {
    '/v1/evidence': 'evidence', '/v1/terms': 'term', '/v1/governance/policies': 'policy', '/v1/governance/committees': 'committee',
    '/v1/governance/meetings': 'meeting', '/v1/governance/actions': 'action', '/v1/governance/decisions': 'decision',
    '/v1/governance/vendors': 'vendor', '/v1/governance/strategy': 'goal', '/v1/reports/saved': 'report',
    '/v1/governance/workflows/templates': 'template', '/v1/governance/workflows/runs': 'run', '/v1/kpis': 'kpi',
    '/v1/audits': 'audit', '/v1/findings': 'finding', '/v1/actions': 'action', '/v1/risks': 'risk', '/v1/surveys': 'survey',
    '/v1/programs': 'program', '/v1/frameworks': 'framework', '/v1/users': 'user', '/v1/colleges': 'college',
    '/v1/course-files': 'course', '/v1/faculty': 'user', '/v1/regulator': 'document',
  }
  for (const { path } of gets.filter((r) => !r.path.includes('{'))) {
    const res = await call(path, { as: home })
    if (res.status === 200) harvest(path, res.data, OWNER[path] ?? singular(path.split('/').at(-1)))
  }
  const readable = [] // concrete URLs the demo university can read
  for (let round = 0; round < 2; round++) {
    for (const { path } of gets.filter((r) => r.path.includes('{'))) {
      const params = [...path.matchAll(/{(\w+)}/g)].map((m) => m[1])
      if (params.some((p) => !pools.has(p))) continue
      const options = params.map((p) => [...pools.get(p)].slice(0, 12))
      for (let i = 0; i < 12; i++) {
        const values = Object.fromEntries(params.map((p, k) => [p, options[k][i % options[k].length]]))
        const url = fill(path, values)
        if (readable.some((r) => r.url === url)) continue
        const res = await call(url, { as: home })
        if (res.status === 200) {
          harvest(url, res.data, singular(path.split('/').filter((s) => !s.startsWith('{')).at(-1)))
          readable.push({ path, url, values })
          if (params.length === 1 && readable.filter((r) => r.path === path).length >= 3) break
        }
      }
    }
  }
  const covered = new Set(readable.map((r) => r.path))
  const uncovered = gets.filter((r) => r.path.includes('{') && !covered.has(r.path)).map((r) => r.path)
  if (uncovered.length) console.log(`   no readable record found for: ${uncovered.join(', ')}`)
  console.log(`5. ${label}: harvested ${[...pools.values()].reduce((n, s) => n + s.size, 0)} ids; ${readable.length} readable URLs over ${covered.size} of ${gets.filter((r) => r.path.includes('{')).length} parameterised GET routes`)
  for (const { url } of readable) {
    const res = await call(url, { as: intruder })
    if (res.status === 200) fail(`${label}: another university read ${url}: ${res.text.slice(0, 100)}`)
    else ok(`isolation GET ${url}`)
  }
  // Writes with the demo university's real ids, as the UK university's QA Director (full rights at home).
  const writes = ROUTES.filter((r) => r.method !== 'GET' && r.path.includes('{') && !r.path.startsWith('/v1/platform/') && !PUBLIC.has(`${r.method} ${r.path}`))
  let tried = 0
  for (const { method, path } of writes) {
    const params = [...path.matchAll(/{(\w+)}/g)].map((m) => m[1])
    if (params.some((p) => !pools.has(p))) continue
    const values = Object.fromEntries(params.map((p) => [p, [...pools.get(p)][0]]))
    const res = await call(fill(path, values), { as: intruder, method, json: method === 'DELETE' ? undefined : {} })
    tried++
    if (res.status < 300) fail(`${label}: another university changed ${method} ${fill(path, values)}: ${res.status}`)
    else if (res.status >= 500) fail(`${method} ${path} with a foreign id: server error ${res.status}`)
    else ok(`isolation ${method} ${path}`)
  }
  console.log(`5. ${label}: ${readable.length} reads and ${tried} writes replayed as another university`)
}
await isolation(qa, other, 'demo -> UK')
await isolation(other, qa, 'UK -> demo')

// 6. Session and CSRF
{
  const flags = qa.cookies.find((c) => /session/i.test(c)) ?? ''
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=lax', 'Path=/']) {
    if (!flags.toLowerCase().includes(flag.toLowerCase())) fail(`session cookie lacks ${flag}`)
    else ok(`cookie ${flag}`)
  }
  if (!/^__Host-/.test(flags)) fail('session cookie is not __Host- prefixed')
  const noToken = await call('/v1/reports/saved', { as: qa, method: 'POST', csrf: false, json: {} })
  if (noToken.status !== 403) fail(`write without CSRF token: ${noToken.status}`)
  const otherToken = await call('/v1/reports/saved', { as: qa, method: 'POST', csrf: false, headers: { 'x-csrf-token': other.csrf }, json: {} })
  if (otherToken.status !== 403) fail(`write with another session's CSRF token: ${otherToken.status}`)
  const formPost = await call('/v1/reports/saved', { as: qa, method: 'POST', csrf: false, headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' }, body: 'name=x' })
  if (formPost.status !== 403) fail(`cross-site form post: ${formPost.status}`)
  for (const cookie of ['__Host-eqms_session=forged', `${qa.cookie.split('=')[0]}=${qa.cookie.split('=')[1].slice(0, -2)}xx`, '']) {
    const res = await call('/v1/auth/me', { headers: { cookie } })
    if (res.status !== 401) fail(`forged or tampered cookie accepted (${res.status})`)
  }
  const throwaway = await signIn('faculty@demo.example.edu')
  await call('/v1/auth/logout', { as: throwaway, method: 'POST' })
  const after = await call('/v1/auth/me', { as: throwaway })
  if (after.status !== 401) fail(`session still works after sign-out (${after.status})`)
  else ok('sign-out ends the session on the server')
  const mass = await call('/v1/me/notification-preferences', { as: reviewer, method: 'PUT', json: { role: 'qaDirector', universityId: ZERO, isAdmin: true } })
  const me = await call('/v1/auth/me', { as: reviewer })
  if (me.data?.role && me.data.role !== 'externalReviewer') fail(`mass assignment changed the role to ${me.data.role}`)
  else ok(`mass assignment ignored (${mass.status})`)
  console.log('6. session and CSRF done')
}

// 7. Injection
{
  const payloads = ["' OR '1'='1", "1; DROP TABLE users--", '{{7*7}}', '${7*7}', '<script>alert(1)</script>', '../../../../etc/passwd', '%00', '‮', 'ا'.repeat(5000)]
  for (const { path } of gets.filter((r) => !r.path.includes('{'))) {
    for (const p of payloads.slice(0, 6)) {
      const q = encodeURIComponent(p)
      const res = await call(`${path}?q=${q}&search=${q}&status=${q}&sort=${q}&program=${q}&limit=${q}&offset=${q}&term=${q}`, { as: qa })
      noLeak(`GET ${path} with injected query`, res)
    }
  }
  for (const p of payloads) {
    noLeak('report run with injected column', await call('/v1/reports/run', { as: qa, method: 'POST', json: { dataset: 'criteria', columns: [p], filters: [{ column: p, op: 'eq', value: p }], sortBy: p, groupBy: p } }))
    noLeak('assistant with injection', await call('/v1/auth/link', { method: 'POST', json: { email: `${p}@example.edu` } }))
  }
  noLeak('malformed JSON', await call('/v1/reports/run', { as: qa, method: 'POST', body: '{"dataset":', headers: { 'content-type': 'application/json' } }))
  noLeak('deeply nested JSON', await call('/v1/reports/run', { as: qa, method: 'POST', body: '['.repeat(5000) + ']'.repeat(5000), headers: { 'content-type': 'application/json' } }))
  noLeak('huge JSON string', await call('/v1/reports/run', { as: qa, method: 'POST', json: { dataset: 'x'.repeat(2_000_000), columns: ['a'] } }))
  noLeak('wrong content type', await call('/v1/reports/run', { as: qa, method: 'POST', body: '<xml/>', headers: { 'content-type': 'application/xml' } }))

  // Stored script: a saved report named with markup is shown on the Reports screen; it must stay text.
  const marker = 'SEC-XSS-PROBE'
  const name = `${marker}<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>`
  const saved = await call('/v1/reports/saved', { as: qa, method: 'POST', json: { name, definition: { dataset: 'criteria', columns: ['code'] } } })
  if (saved.status !== 201 && saved.status !== 200) fail(`could not save the probe report: ${saved.status} ${saved.text.slice(0, 120)}`)
  else {
    const browser = await chromium.launch()
    const context = await browser.newContext({ ignoreHTTPSErrors: true })
    await context.addCookies([{ name: 'eqms-locale', value: 'en', url: BASE }])
    const page = await context.newPage()
    let dialog = false
    page.on('dialog', async (d) => {
      dialog = true
      await d.dismiss()
    })
    await page.request.post(`${BASE}/api/v1/auth/dev-sign-in`, { data: { email: qa.email } })
    await page.goto(`${BASE}/reports`)
    await page.waitForLoadState('networkidle').catch(() => {})
    const ran = await page.evaluate(() => window.__xss === 1)
    const shown = await page.getByText(marker, { exact: false }).count()
    if (ran || dialog) fail('stored script in a report name ran in the browser')
    else if (!shown) fail('probe report name not shown on /reports (could not verify escaping)')
    else ok('stored markup shown as text, never run')
    await browser.close()
    const id = saved.data?.id ?? saved.data?.find?.((r) => r.name === name)?.id
    const list = id ? null : await call('/v1/reports/saved', { as: qa })
    const reportId = id ?? (Array.isArray(list?.data) ? list.data : list?.data?.items ?? []).find((r) => r.name === name)?.id
    const removed = reportId ? await call(`/v1/reports/saved/${reportId}`, { as: qa, method: 'DELETE' }) : { status: 0 }
    if (removed.status !== 204) fail(`could not delete the probe report (${removed.status}); delete "${marker}" by hand`)
  }
  console.log('7. injection done')
}

// 8. Server-side request forgery through the Moodle address (the University Admin can set it).
{
  const before = await call('/v1/integrations/moodle', { as: qa })
  for (const url of ['https://169.254.169.254/latest/meta-data', 'https://metadata.google.internal', 'https://localhost', 'https://127.0.0.1', 'https://[::1]', 'https://10.0.0.5', 'https://192.168.1.1', 'https://db:5432', 'https://api:8000', 'http://moodle.example.edu', 'file:///etc/passwd', 'gopher://x', 'https://0x7f000001', 'https://2130706433', 'https://127.1', 'https://localtest.me', 'https://moodle.example.edu@127.0.0.1']) {
    const res = await call('/v1/integrations/moodle', { as: qa, method: 'PUT', json: { baseUrl: url, token: 'probe-token-not-real', studentField: 'idnumber' } })
    if (res.status < 300) {
      fail(`Moodle address accepted: ${url}`)
      const test = await call('/v1/integrations/moodle/test', { as: qa, method: 'POST' })
      if (test.status < 300 && test.data?.lastError == null) fail(`Moodle test reached ${url}`)
    } else if (res.status === 502 && res.data?.fields?.[0] === 'unreachable') ok(`moodle ${url} does not resolve here`)
    else if (res.status !== 422) fail(`Moodle address ${url}: expected 422, got ${res.status} ${res.text.slice(0, 80)}`)
    else noLeak(`moodle ${url}`, res)
  }
  const after = await call('/v1/integrations/moodle', { as: qa })
  if (JSON.stringify(before.data) !== JSON.stringify(after.data) && before.status === 200) {
    fail('the Moodle connection changed during the SSRF probes')
    if (before.data?.baseUrl == null) await call('/v1/integrations/moodle', { as: qa, method: 'DELETE' })
  }
  console.log('8. SSRF done')
}

// 9. Host header and open redirects
{
  const email = 'qa@demo.example.edu'
  await call('/v1/auth/link', { method: 'POST', json: { email }, headers: { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'http', forwarded: 'host=evil.example' } })
  await sleep(1500)
  const out = execSync('docker compose exec -T api tail -20 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  const last = out.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.to === email && m.kind === 'login_link').at(-1)
  if (!last) fail('no sign-in link was written for the host-header probe')
  else if (/evil\.example/.test(JSON.stringify(last))) fail('a forged host ended up in the sign-in link')
  else ok('sign-in link uses the configured address')
  for (const next of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) {
    const res = await call(`/v1/auth/sso/start?email=qa%40demo.example.edu&next=${encodeURIComponent(next)}&redirect=${encodeURIComponent(next)}`)
    const location = res.headers.get('location') ?? ''
    if (/evil\.example|javascript:/i.test(location)) fail(`open redirect through SSO start: ${location}`)
    else ok(`sso start ${next}`)
  }
  for (const path of ['/sign-in?next=https://evil.example', '/sign-in?next=//evil.example', '/sign-in?callbackUrl=https://evil.example']) {
    const res = await fetch(`${BASE}${path}`, { redirect: 'manual' })
    if (/evil\.example/.test(res.headers.get('location') ?? '')) fail(`open redirect on ${path}`)
  }
  console.log('9. host header and redirects done')
}

// 10. Errors and odd paths
{
  for (const path of ['/v1/evidence/%2e%2e%2f%2e%2e%2fetc%2fpasswd', '/v1/criteria/not-a-uuid', '/v1/criteria/00000000-0000-0000-0000-00000000000g', `/v1/evidence/${'A'.repeat(5000)}`, '/v1/regulator/documents/..%2F..%2Fsecrets/file', '/docs', '/openapi.json', '/v1/openapi.json', '/redoc']) {
    const res = await call(path, { as: qa })
    noLeak(`odd path ${path.slice(0, 60)}`, res)
    if (/openapi|docs|redoc/.test(path) && res.status === 200 && /swagger|openapi/i.test(res.text)) fail(`API documentation is exposed at ${path}`)
  }
  for (const path of ['/.env', '/.git/config', '/api/.env', '/_next/../../.env', '/deploy/vm/.env', '/server.js', '/package.json']) {
    const res = await fetch(`${BASE}${path}`, { redirect: 'manual' })
    const text = await res.text()
    if (res.status === 200 && /SECRET|DATABASE_URL|\[core\]|"dependencies"/.test(text)) fail(`${path} is served`)
    else ok(`not served ${path}`)
  }
  console.log('10. errors done')
}

// 11. Rate limiting on sign-in links (a fresh API process keeps its own counters; run this last).
{
  let limited = null
  for (let i = 0; i < 40 && !limited; i++) {
    const res = await call('/v1/auth/link', { method: 'POST', json: { email: `rate-${i}@nowhere.example.edu` }, headers: { 'x-expect-429': '1' } })
    if (res.status === 429) limited = res
  }
  if (!limited) fail('40 sign-in link requests in a row were never rate limited')
  else {
    ok('sign-in links are rate limited')
    const retry = limited.headers.get('retry-after')
    if (retry !== '900') fail(`a 429 on sign-in links says Retry-After ${retry}, expected 900 (the 15-minute window)`)
    else ok('the 429 carries Retry-After: 900')
  }
  console.log('11. rate limiting done')
}

// 12. Local only, and the new rights
{
  const published = execSync('docker compose port caddy 443', { cwd: VM }).toString().trim().split('\n')
  if (!published.length || published.some((line) => !/^(127\.0\.0\.1|\[::1\]):\d+$/.test(line))) {
    fail(`Caddy is published beyond this computer: ${published.join(', ')} (set CADDY_BIND_ADDRESS=127.0.0.1)`)
  } else ok(`Caddy published on ${published.join(', ')} only`)
  // Past the BFF, inside the API container: the address the BFF forwards decides. The proxy secret stays in the
  // container (read from its environment, never printed); only status codes come back.
  const probe = `
import json, os, urllib.request, urllib.error
def status(ip):
    req = urllib.request.Request('http://127.0.0.1:8000/v1/auth/dev-sign-in', headers={'x-proxy-secret': os.environ['PROXY_SECRET'], 'x-proxy-client-ip': ip})
    try:
        return urllib.request.urlopen(req, timeout=10).status
    except urllib.error.HTTPError as e:
        return e.code
print(json.dumps({ip: status(ip) for ip in ('127.0.0.1', '172.18.0.1', '203.0.113.9', '192.168.0.107', '10.0.0.5')}))
`
  const seen = JSON.parse(execSync('docker compose exec -T api python -', { cwd: VM, input: probe }).toString())
  const want = { '127.0.0.1': 200, '172.18.0.1': 200, '203.0.113.9': 404, '192.168.0.107': 404, '10.0.0.5': 404 }
  for (const [ip, code] of Object.entries(want)) {
    if (seen[ip] !== code) fail(`quick sign-in for a caller at ${ip}: expected ${code}, got ${seen[ip]}`)
    else ok(`quick sign-in for ${ip}: ${code}`)
  }
  const link = await call(`/v1/courses/${ZERO}/moodle`, { as: faculty, method: 'PUT', json: { shortName: 'CS101-F25' } })
  if (link.status !== 403) fail(`Faculty linking a course to Moodle: expected 403, got ${link.status}`)
  else ok('Faculty cannot link a course to Moodle (403)')
  console.log('12. local only and rights done')
}

console.log(`\n${checks} checks passed, ${failures.length} failed`)
if (failures.length) process.exit(1)
console.log('stack security check passed')
