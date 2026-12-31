// Stack performance check (phase 11, release readiness). Run from frontend/, stack running and seeded:
//   node scripts/stack-performance-check.mjs [--users 10,25,50] [--seconds 60]
//
// 1. Screen timings: the QA Director opens every screen three times (warm); the median time until the network is
//    quiet is reported per screen, with a budget of 3 s.
// 2. The API calls those screens made (GET only) become the load mix. For each level of simultaneous users, that
//    many workers, signed in as the six demo roles in turn, repeat random calls from the mix for --seconds through
//    Caddy (HTTPS, as in production). Reported: requests a second, median, p95 and p99 latency, 5xx and network
//    errors (any is a failure), 429s (rate limits, reported, not failures, but each must carry Retry-After in
//    seconds), and each container's peak CPU and memory.
// Nothing is written: GET requests only.
import './localhost-dns.mjs'
import { chromium, request as playwrightRequest } from '@playwright/test'
import { spawn } from 'node:child_process'

const BASE = process.env.STACK_URL ?? 'https://eqms.localhost:8443'
const ROUTES = [
  '/dashboard', '/accreditation', '/evidence', '/outcomes', '/academics', '/course-files', '/surveys', '/kpis',
  '/audits', '/governance', '/reports', '/vendors', '/admin', '/settings',
]
const ROLES = ['qa', 'admin', 'dean', 'coordinator', 'faculty', 'reviewer']
const arg = (name, fallback) => {
  const at = process.argv.indexOf(name)
  return at > 0 ? process.argv[at + 1] : fallback
}
const LEVELS = arg('--users', '10,25,50').split(',').map(Number)
const SECONDS = Number(arg('--seconds', '60'))
const SCREEN_BUDGET_MS = 3000
const problems = []
const fail = (what) => {
  problems.push(what)
  console.log(`FAIL - ${what}`)
}
const percentile = (values, p) => {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]
}

// --- 1. Screens ---
const browser = await chromium.launch()
const context = await browser.newContext({ ignoreHTTPSErrors: true })
await context.addCookies([{ name: 'eqms-locale', value: 'en', url: BASE }])
const page = await context.newPage()
const signed = await page.request.post(`${BASE}/api/v1/auth/dev-sign-in`, { data: { email: 'qa@demo.example.edu' } })
if (!signed.ok()) throw new Error(`quick sign-in refused: ${signed.status()}`)
const mix = new Set()
page.on('response', (r) => {
  const url = new URL(r.url())
  if (r.request().method() === 'GET' && url.pathname.startsWith('/api/v1/') && r.status() === 200) {
    mix.add(url.pathname + url.search)
  }
})
console.log('Screen | median ms (3 warm loads)')
for (const route of ROUTES) {
  const times = []
  for (let i = 0; i < 4; i++) {
    const started = Date.now()
    await page.goto(`${BASE}${route}`)
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
    if (i > 0) times.push(Date.now() - started) // the first load warms the compiled page and caches
  }
  const median = percentile(times, 50)
  console.log(`${route} | ${median}`)
  if (median > SCREEN_BUDGET_MS) fail(`${route} took ${median} ms (budget ${SCREEN_BUDGET_MS} ms)`)
}
await browser.close()
const paths = [...mix].filter((p) => !p.includes('/auth/') && !p.includes('/file') && !p.includes('/export'))
console.log(`load mix: ${paths.length} GET endpoints seen on the screens`)

// --- 2. Load ---
function sampleStats() {
  const peaks = {}
  const child = spawn('docker', ['stats', '--format', '{{.Name}};{{.CPUPerc}};{{.MemUsage}}'], { shell: false })
  child.stdout.on('data', (chunk) => {
    for (const line of chunk.toString().split('\n')) {
      const [name, cpu, mem] = line.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split(';')
      if (!name?.startsWith('eqms-') || !mem) continue
      const cpuValue = parseFloat(cpu)
      const memValue = mem.split('/')[0].trim()
      const mib = memValue.endsWith('GiB') ? parseFloat(memValue) * 1024 : parseFloat(memValue)
      const peak = (peaks[name] ??= { cpu: 0, mib: 0 })
      peak.cpu = Math.max(peak.cpu, cpuValue || 0)
      peak.mib = Math.max(peak.mib, mib || 0)
    }
  })
  return { stop: () => (child.kill(), peaks) }
}

const sessions = []
for (const role of ROLES) {
  const ctx = await playwrightRequest.newContext({ baseURL: BASE, ignoreHTTPSErrors: true })
  const r = await ctx.post('/api/v1/auth/dev-sign-in', { data: { email: `${role}@demo.example.edu` } })
  if (!r.ok()) throw new Error(`quick sign-in refused for ${role}`)
  sessions.push(ctx)
}

for (const users of LEVELS) {
  const latencies = []
  let errors = 0
  let limited = 0
  let forbidden = 0
  const stats = sampleStats()
  const until = Date.now() + SECONDS * 1000
  await Promise.all(
    Array.from({ length: users }, async (_, index) => {
      const ctx = sessions[index % sessions.length]
      while (Date.now() < until) {
        const path = paths[Math.floor(Math.random() * paths.length)]
        const started = performance.now()
        try {
          const response = await ctx.get(path, { timeout: 30000 })
          const status = response.status()
          await response.body()
          latencies.push(performance.now() - started)
          if (status >= 500) errors++
          else if (status === 429) {
            limited++
            // Every 429 says when to try again, in whole seconds (QA review).
            if (!/^\d+$/.test(response.headers()['retry-after'] ?? '')) errors++
          }
          else if (status === 403 || status === 402 || status === 404) forbidden++ // other roles see less
        } catch {
          errors++
        }
      }
    }),
  )
  const peaks = stats.stop()
  const rps = (latencies.length / SECONDS).toFixed(1)
  console.log(
    `\n${users} users for ${SECONDS} s: ${latencies.length} requests (${rps}/s); median ${percentile(latencies, 50).toFixed(0)} ms, ` +
      `p95 ${percentile(latencies, 95).toFixed(0)} ms, p99 ${percentile(latencies, 99).toFixed(0)} ms; ` +
      `errors ${errors}, rate-limited ${limited}, not allowed for that role ${forbidden}`,
  )
  for (const [name, peak] of Object.entries(peaks).sort()) console.log(`  ${name}: peak CPU ${peak.cpu.toFixed(0)}%, peak memory ${peak.mib.toFixed(0)} MiB`)
  if (errors) fail(`${users} users: ${errors} server or network errors`)
}
for (const ctx of sessions) await ctx.dispose()
if (problems.length) {
  console.log(`${problems.length} problem(s)`)
  process.exit(1)
}
console.log('stack performance check passed')
