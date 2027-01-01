import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { expect, test } from './fixtures'

/**
 * Security review M1: public pages must forward the visitor's address to the API, and the API's 429 must read
 * "try again later", not "not found". The shared server on 3100 has no API, so this file starts a stand-in API
 * (it only records headers and answers fixed fictional bodies) and a second production server pointed at it. The
 * owner's stack and data are not touched.
 */
const PORT = 3107
const BASE = `http://localhost:${PORT}`
const SECRET = 'e2e-stand-in-secret'
const VISITOR = '203.0.113.7'
const SPOOFED = '10.9.9.9'

interface Seen {
  path: string
  clientIp: string | undefined
  secret: string | undefined
}

const PAGE = {
  university: 'Example University',
  contact: 'quality@example.edu',
  policies: [{ code: 'POL-1', title: 'Assessment policy', version: '2', approvedOn: '2026-09-01' }],
  committees: [],
}
const SURVEY = { token: 'open-survey', title: { en: 'Exit survey' }, status: 'open', closesOn: null, questions: [] }

const seen: Seen[] = []
let api: Server
let web: ChildProcess

function answer(request: IncomingMessage): { status: number; body: unknown } {
  const url = request.url ?? ''
  if (url === '/v1/public/transparency/busy-university') return { status: 429, body: { error: 'rate_limited' } }
  if (url === '/v1/public/transparency/example-university') return { status: 200, body: PAGE }
  if (url === '/v1/public/surveys/busy-survey') return { status: 429, body: { error: 'rate_limited' } }
  if (url === '/v1/public/surveys/open-survey') return { status: 200, body: SURVEY }
  if (url === '/v1/public/surveys/open-survey/responses') return { status: 429, body: { error: 'rate_limited' } }
  return { status: 404, body: { error: 'not_found' } }
}

async function waitFor(url: string, deadline: number) {
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).status < 500) return
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`${url} did not start`)
}

const seenFor = (prefix: string) => seen.filter((entry) => entry.path.startsWith(prefix))

test.describe.configure({ mode: 'serial' })

test.describe('public pages behind a per-address limit (security review M1)', () => {
  test.beforeAll(async () => {
    test.setTimeout(120_000)
    api = createServer((request, response) => {
      seen.push({
        path: request.url ?? '',
        clientIp: request.headers['x-proxy-client-ip'] as string | undefined,
        secret: request.headers['x-proxy-secret'] as string | undefined,
      })
      const { status, body } = answer(request)
      request.resume()
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    })
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve))
    const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`
    const next = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next')
    web = spawn(process.execPath, [next, 'start', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: { ...process.env, API_URL: apiUrl, PROXY_SECRET: SECRET, NEXT_TELEMETRY_DISABLED: '1' },
      stdio: 'ignore',
    })
    await waitFor(`${BASE}/sign-in`, Date.now() + 110_000)
  })

  test.afterAll(async () => {
    web?.kill()
    await new Promise((resolve) => (api ? api.close(resolve) : resolve(undefined)))
  })

  test.beforeEach(async ({ page }) => {
    // What Caddy sends: the visitor's address last. The first entry is what a client could have put there itself.
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': `${SPOOFED}, ${VISITOR}` })
  })

  test('the transparency page forwards the visitor, not the web server, with the proxy secret', async ({ page }) => {
    seen.length = 0
    await page.goto(`${BASE}/transparency/example-university`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Example University')
    const calls = seenFor('/v1/public/transparency/')
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) expect(call).toMatchObject({ clientIp: VISITOR, secret: SECRET })
  })

  test('a 429 from the API says "try again later" instead of "not found"', async ({ page }) => {
    const response = await page.goto(`${BASE}/transparency/busy-university`)
    expect(response?.status()).not.toBe(404)
    await expect(page.getByRole('heading', { name: 'Too many requests' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/transparency/busy-university')
  })

  test('in Arabic the busy state is translated and right to left', async ({ page }) => {
    await page.context().addCookies([{ name: 'eqms-locale', value: 'ar', url: BASE }])
    await page.goto(`${BASE}/transparency/busy-university`)
    await expect(page.getByRole('heading', { name: 'طلبات كثيرة جدًا' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.getByRole('link', { name: 'حاول مرة أخرى' })).toBeVisible()
  })

  test('a busy survey link says "try again later" too', async ({ page }) => {
    seen.length = 0
    await page.goto(`${BASE}/respond/busy-survey`)
    await expect(page.getByRole('heading', { name: 'Too many requests' })).toBeVisible()
    expect(seenFor('/v1/public/surveys/busy-survey')[0]).toMatchObject({ clientIp: VISITOR, secret: SECRET })
  })

  test('a survey answer refused with 429 asks the respondent to try again later', async ({ page }) => {
    seen.length = 0
    await page.goto(`${BASE}/respond/open-survey`)
    await page.getByRole('button', { name: 'Submit response' }).click()
    await expect(page.getByText(/try again in a few minutes/)).toBeVisible()
    expect(seenFor('/v1/public/surveys/open-survey/responses')[0]).toMatchObject({ clientIp: VISITOR, secret: SECRET })
  })
})
