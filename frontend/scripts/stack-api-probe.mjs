// Stack API probe: hostile and edge-case requests over the public URL, as a signed-in QA Director and as
// Faculty. Every probe states the status it expects; anything else (and every 5xx) fails.
// Run from frontend/, stack running: node scripts/stack-api-probe.mjs. Tokens are never printed.
import './localhost-dns.mjs'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0' // Caddy's local certificate
const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const API = `${BASE}/api/v1`
const VM = new URL('../../deploy/vm/', import.meta.url)
const SAMPLES = new URL('../../samples/evidence/', import.meta.url)
const failures = []

function lastLink(email) {
  const out = execSync('docker compose exec -T api tail -40 /data/outbox/outbox.jsonl', { cwd: VM }).toString()
  const mail = out.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.to === email && m.kind === 'login_link').at(-1)
  return mail ? { at: mail.sent_at, token: mail.body.match(/#token=([A-Za-z0-9_-]+)/)[1] } : null
}

async function signIn(email) {
  const before = lastLink(email)?.at
  await fetch(`${API}/auth/link`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) })
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 250))
    const link = lastLink(email)
    if (link && link.at !== before) {
      const res = await fetch(`${API}/auth/verify`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: link.token }),
      })
      if (res.status !== 200) throw new Error(`verify ${res.status}`)
      const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
      return { cookie, csrf: (await res.json()).csrfToken }
    }
  }
  throw new Error(`no link for ${email}`)
}

async function probe(name, expected, path, { as, method = 'GET', json, form, csrf = true, headers = {}, redirect = 'follow', location } = {}) {
  const h = { ...headers }
  if (as) h.cookie = as.cookie
  if (as && csrf && method !== 'GET') h['x-csrf-token'] = as.csrf
  if (json !== undefined) h['content-type'] = 'application/json'
  const res = await fetch(`${API}${path}`, { method, headers: h, redirect, body: form ?? (json !== undefined ? JSON.stringify(json) : undefined) })
  const body = await res.text()
  const statusOk = Array.isArray(expected) ? expected.includes(res.status) : res.status === expected
  // For redirects: where it sends the browser.
  const ok = statusOk && (location === undefined || res.headers.get('location') === location)
  if (!ok || res.status >= 500) {
    failures.push(`${name}: expected ${expected}, got ${res.status} ${body.slice(0, 160)}`)
    console.log(`FAIL - ${name}: expected ${expected}, got ${res.status} ${body.slice(0, 160)}`)
  } else console.log(`ok - ${name} (${res.status})`)
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

function uploadForm(fields, file = { name: 'en-policy.pdf', bytes: readFileSync(new URL('en-policy.pdf', SAMPLES)), type: 'application/pdf' }) {
  const form = new FormData()
  if (file) form.append('file', new Blob([file.bytes], { type: file.type }), file.name)
  for (const [k, v] of Object.entries({ title: 'Probe policy', type: 'policy', program: 'BS Computer Science', owner: 'QA Office', ...fields })) {
    if (v !== undefined) form.append(k, v)
  }
  return form
}

const qa = await signIn('stack.qa@example.edu')
const faculty = await signIn('stack.faculty@example.edu')

// Signed out
await probe('signed out: list evidence', 401, '/evidence')
await probe('signed out: me', 401, '/auth/me')
await probe('forged cookie', 401, '/evidence', { headers: { cookie: 'eqms_session=forged; __Host-eqms_session=forged' } })
await probe('bad link token', 400, '/auth/verify', { method: 'POST', json: { token: 'x'.repeat(43) } })
await probe('empty link token', [400, 422], '/auth/verify', { method: 'POST', json: { token: '' } })
await probe('link for unknown address still 202 (no enumeration)', 202, '/auth/link', { method: 'POST', json: { email: 'nobody@example.edu' } })
await probe('link with junk address', [202, 422], '/auth/link', { method: 'POST', json: { email: 'not-an-email' } })
await probe('link with non-JSON body', 422, '/auth/link', { method: 'POST', headers: { 'content-type': 'application/json' }, form: '{oops' })

// CSRF
await probe('write without CSRF header', 403, '/evidence/EV-999', { as: qa, method: 'DELETE', csrf: false })
await probe('write with wrong CSRF header', 403, '/evidence/EV-999', { as: qa, method: 'DELETE', csrf: false, headers: { 'x-csrf-token': 'wrong' } })

// Not found and malformed ids
await probe('unknown evidence code', 404, '/evidence/EV-99999', { as: qa })
await probe('path traversal as code', [404, 422], '/evidence/..%2F..%2Fetc%2Fpasswd', { as: qa })
await probe('criterion id not a uuid', 422, '/criteria/not-a-uuid', { as: qa })
await probe('unknown criterion', 404, '/criteria/00000000-0000-0000-0000-000000000000', { as: qa })
await probe('unknown framework', 404, '/frameworks/00000000-0000-0000-0000-000000000000', { as: qa })
await probe('unknown user patch', 404, '/users/00000000-0000-0000-0000-000000000000', { as: qa, method: 'PATCH', json: { role: 'faculty' } })

// Uploads
await probe('upload: exe renamed to pdf', 422, '/evidence', { as: qa, method: 'POST', form: uploadForm({}, { name: 'run.pdf', bytes: Buffer.from('MZ\x90\x00binary'), type: 'application/pdf' }) })
await probe('upload: html renamed to pdf', 422, '/evidence', { as: qa, method: 'POST', form: uploadForm({}, { name: 'x.pdf', bytes: Buffer.from('<html><script>alert(1)</script></html>'), type: 'application/pdf' }) })
await probe('upload: disallowed extension', 422, '/evidence', { as: qa, method: 'POST', form: uploadForm({}, { name: 'x.svg', bytes: Buffer.from('<svg/>'), type: 'image/svg+xml' }) })
await probe('upload: empty file', 422, '/evidence', { as: qa, method: 'POST', form: uploadForm({}, { name: 'empty.pdf', bytes: Buffer.alloc(0), type: 'application/pdf' }) })
await probe('upload: no file', 422, '/evidence', { as: qa, method: 'POST', form: uploadForm({}, null) })
await probe('upload: missing title', 422, '/evidence', { as: qa, method: 'POST', form: uploadForm({ title: '' }) })
await probe('upload: unknown type', 422, '/evidence', { as: qa, method: 'POST', form: uploadForm({ type: 'malware' }) })
await probe('upload: impossible date', 422, '/evidence', { as: qa, method: 'POST', form: uploadForm({ expiresOn: '2026-13-40' }) })
await probe('upload: 5000-char title', 422, '/evidence', { as: qa, method: 'POST', form: uploadForm({ title: 'x'.repeat(5000) }) })
const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(21 * 1024 * 1024, 32)])
await probe('upload: over the 20 MB limit (under the proxy cap)', 413, '/evidence', { as: qa, method: 'POST', form: uploadForm({}, { name: 'big.pdf', bytes: big, type: 'application/pdf' }) })
await probe('upload as faculty is allowed (editor)', 201, '/evidence', { as: faculty, method: 'POST', form: uploadForm({ title: 'Faculty probe' }) }).then(
  async (doc) => doc?.id && (await probe('faculty deletes own upload', 204, `/evidence/${doc.id}`, { as: faculty, method: 'DELETE' })),
)
const xss = await probe('upload: script in title is stored as text', 201, '/evidence', {
  as: qa, method: 'POST', form: uploadForm({ title: '<img src=x onerror=alert(1)> Probe', owner: '"><script>alert(2)</script>' }),
})
const filename = await probe('upload: traversal file name is neutralised', 201, '/evidence', {
  as: qa, method: 'POST', form: uploadForm({ title: 'Traversal name' }, { name: '../../../etc/passwd.pdf', bytes: readFileSync(new URL('en-policy.pdf', SAMPLES)), type: 'application/pdf' }),
})
if (filename?.fileName && /[\\/]|\.\./.test(filename.fileName)) failures.push(`file name kept a path: ${filename.fileName}`)

// Roles
await probe('faculty: list users', 403, '/users', { as: faculty })
await probe('faculty: audit log', 403, '/audit-log', { as: faculty })
await probe('faculty: invite', 403, '/users', { as: faculty, method: 'POST', json: { name: 'X', email: 'x@example.edu', role: 'qaDirector' } })
// Since REG-1 only the Super Admin console imports frameworks: the route refuses the method for everyone.
await probe('faculty: import framework', [403, 405], '/frameworks', { as: faculty, method: 'POST', json: {} })
const frameworks = await probe('qa: list frameworks', 200, '/frameworks', { as: qa })
const fw = await probe('qa: framework detail', 200, `/frameworks/${frameworks[0].id}`, { as: qa })
const criterionId = fw.standards?.[0]?.criteria?.[0]?.id ?? fw.criteria?.[0]?.id
if (criterionId) {
  await probe('faculty: evaluate criterion', 403, `/criteria/${criterionId}/evaluate`, { as: faculty, method: 'POST' })
  await probe('faculty: review criterion', 403, `/criteria/${criterionId}/reviews`, { as: faculty, method: 'POST', json: { decision: 'accepted' } })
  await probe('qa: review with bad decision', 422, `/criteria/${criterionId}/reviews`, { as: qa, method: 'POST', json: { decision: 'maybe' } })
} else failures.push('no criterion id found in framework detail')
const users = await probe('qa: list users', 200, '/users', { as: qa })
const me = users.find((u) => u.email === 'stack.qa@example.edu')
await probe('qa: cannot change own role', [403, 409, 422], `/users/${me.id}`, { as: qa, method: 'PATCH', json: { role: 'faculty' } })
await probe('qa: cannot suspend self', [403, 409, 422], `/users/${me.id}`, { as: qa, method: 'PATCH', json: { status: 'suspended' } })
await probe('qa: invite with bad role', 422, '/users', { as: qa, method: 'POST', json: { name: 'X', email: 'x@example.edu', role: 'god' } })
await probe('qa: invite existing address', 409, '/users', { as: qa, method: 'POST', json: { name: 'Dup', email: 'stack.faculty@example.edu', role: 'faculty' } })

// Single sign-on (AUTH-3). No university here has it set up, so every start and callback is refused, without a 5xx;
// the refusal page is told only a short reason (unavailable, expired), never anything about an account.
const refusedAt = (reason) => `/sign-in/sso-refused?reason=${reason}`
await probe('sso: discover an unconfigured domain', 200, '/auth/sso/discover', { method: 'POST', json: { email: 'stack.qa@example.edu' } })
await probe('sso: discover a non-address', 200, '/auth/sso/discover', { method: 'POST', json: { email: 'not an address' } })
await probe('sso: discover an oversized address', 422, '/auth/sso/discover', { method: 'POST', json: { email: `${'x'.repeat(400)}@example.edu` } })
await probe('sso: start for an unconfigured domain', 303, '/auth/sso/start?domain=example.edu', { redirect: 'manual', location: refusedAt('unavailable') })
await probe('sso: start with a hostile domain', 303, `/auth/sso/start?domain=${encodeURIComponent('../../evil.example\r\nx')}`, { redirect: 'manual', location: refusedAt('unavailable') })
await probe('sso: forged callback', 303, '/auth/sso/callback?state=forged&code=forged', { redirect: 'manual', location: refusedAt('expired') })
await probe('sso: callback without state or cookie', 303, '/auth/sso/callback', { redirect: 'manual', location: refusedAt('expired') })
await probe('sso: callback with an oversized state', 303, `/auth/sso/callback?state=${'s'.repeat(5000)}&code=x`, { redirect: 'manual', location: refusedAt('expired') })
await probe('sso: callback with a forged browser cookie', 303, '/auth/sso/callback?state=forged&code=x', {
  redirect: 'manual', location: refusedAt('expired'), headers: { cookie: '__Host-eqms_sso=forged; eqms_sso=forged' },
})
await probe('sso: faculty cannot read the set-up', 403, '/sso', { as: faculty })
await probe('sso: qa reads the set-up', 200, '/sso', { as: qa })
await probe('sso: a university session cannot set up single sign-on', 401, `/platform/universities/${me.id}/sso`, {
  as: qa, method: 'PUT', json: { provider: 'entra', tenant: 'common', clientId: 'x', clientSecret: 'x', domains: ['example.edu'] },
})
const facultyUser = users.find((u) => u.email === 'stack.faculty@example.edu')
await probe('sso: faculty cannot clear a link', 403, `/users/${facultyUser.id}/sso-link`, { as: faculty, method: 'DELETE' })
await probe('sso: clearing an unlinked person is refused', 409, `/users/${facultyUser.id}/sso-link`, { as: qa, method: 'DELETE' })
await probe('sso: clearing without CSRF is refused', 403, `/users/${facultyUser.id}/sso-link`, { as: qa, method: 'DELETE', csrf: false })

// Clean up what the probe created.
for (const doc of [xss, filename]) if (doc?.id) await probe(`cleanup ${doc.id}`, 204, `/evidence/${doc.id}`, { as: qa, method: 'DELETE' })

console.log(failures.length ? `\n${failures.length} failure(s)\n${failures.join('\n')}` : '\nall probes as expected')
process.exit(failures.length ? 1 : 0)
