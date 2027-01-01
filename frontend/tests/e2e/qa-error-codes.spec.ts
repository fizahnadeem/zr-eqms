import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import type { Page, Route } from '@playwright/test'
import { expect, test } from './fixtures'

/**
 * Phase 11 QA, frontend side of the API's newer refusals. Signed-in screens need a session, so this file starts a
 * stand-in API that answers only GET /v1/auth/me (the role comes from a test cookie) and a second production
 * server pointed at it. Every browser call is answered by page.route with fixed fictional records. The owner's
 * stack and data are not touched.
 */
const PORT = 3108
const BASE = `http://localhost:${PORT}`
const NOW = '2026-11-02T09:30:00.123456Z'

type Role = 'qaDirector' | 'faculty'
type Handler = (route: Route, method: string, path: string) => Promise<boolean> | boolean

let api: Server
let web: ChildProcess

function session(role: Role) {
  return {
    userId: `u-${role}`,
    email: `${role}@example.edu`,
    name: role === 'faculty' ? 'Test Faculty' : 'Test Director',
    role,
    universityId: 'uni-1',
    universityName: 'Example University',
    accessExpiresAt: null,
    dataMode: 'synthetic',
    plan: 'enterprise',
    features: ['ai', 'outcomes', 'quality'],
  }
}

const COURSE = {
  id: 'course-1',
  code: 'CS101',
  title: 'Programming',
  term: 'Fall 2026',
  instructor: 'Test Faculty',
  instructorId: 'u-faculty',
  clos: [{ id: 'clo-1', code: 'CLO1', statement: 'Write programs', target: 70, contributions: { PLO1: 2 }, students: 0, attainment: null, attained: null }],
  ploAttainment: {},
  lastImport: null,
  marksRows: 0,
  students: 0,
}
const PROGRAM = {
  id: 'prog-1',
  code: 'BSCS',
  name: 'Computer Science',
  passThreshold: 60,
  peos: [],
  plos: [{ id: 'plo-1', code: 'PLO1', statement: 'Solve problems', bloom: 'apply', target: 70, peos: [], attainment: null, attained: null }],
  courses: [COURSE],
  trend: [],
}
const GOAL = {
  id: 'goal-1',
  code: 'G-1',
  title: 'Raise graduate employability',
  description: '',
  ownerName: 'Test Director',
  ownerId: 'u-qaDirector',
  startsOn: null,
  endsOn: null,
  status: 'active',
  kpis: [],
  onTarget: 0,
  measured: 0,
  createdBy: 'Test Director',
  createdAt: NOW,
  updatedAt: NOW,
}
const RUN = {
  id: 'run-1',
  code: 'WF-001',
  templateId: 'tpl-1',
  templateName: 'Policy approval',
  targetType: 'other',
  targetCode: '',
  title: 'Assessment policy review',
  status: 'running',
  currentStep: 0,
  steps: [{ position: 0, name: 'Dean sign-off', role: 'qaDirector', decision: null, decidedBy: null, note: '', decidedAt: null }],
  startedBy: 'Test Director',
  startedById: 'u-qaDirector',
  startedAt: NOW,
  finishedAt: null,
  canDecide: true,
  canCancel: false,
}

/** Answers the shared calls (session check, CSRF, scope, owners); `handle` answers the rest, else 404. */
async function stand(page: Page, role: Role, handle: Handler) {
  await page.context().addCookies([{ name: 'e2e-role', value: role, url: BASE }])
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const apiPath = url.pathname.replace('/api/v1', '')
    if (await handle(route, request.method(), apiPath)) return
    if (apiPath === '/auth/me') return route.fulfill({ json: session(role) })
    if (apiPath === '/auth/csrf') return route.fulfill({ json: { csrfToken: 'e2e-csrf' } })
    if (apiPath === '/me/scope') {
      const whole = role === 'qaDirector'
      return route.fulfill({ json: { whole, programIds: [], courseIds: ['course-1'], seenProgramIds: ['prog-1'] } })
    }
    if (['/governance/committees', '/governance/meetings', '/governance/policies', '/governance/decisions', '/governance/people'].includes(apiPath)) {
      return route.fulfill({ json: [] })
    }
    if (apiPath === '/governance/transparency') {
      return route.fulfill({ json: { enabled: false, contact: null, slug: 'example-university', updatedBy: null, updatedAt: null } })
    }
    if (apiPath === '/action-owners') return route.fulfill({ json: [{ id: 'u-qaDirector', name: 'Test Director' }] })
    return route.fulfill({ status: 404, json: { error: 'not_found' } })
  })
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

test.describe.configure({ mode: 'serial' })

test.describe('phase 11 QA: newer API refusals read as plain words', () => {
  test.beforeAll(async () => {
    test.setTimeout(120_000)
    api = createServer((request, response) => {
      const role = /e2e-role=(\w+)/.exec(request.headers.cookie ?? '')?.[1] as Role | undefined
      request.resume()
      if (request.url === '/v1/auth/me' && role) {
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(session(role)))
        return
      }
      response.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'not_found' }))
    })
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve))
    const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`
    const next = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next')
    web = spawn(process.execPath, [next, 'start', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: { ...process.env, API_URL: apiUrl, PROXY_SECRET: 'e2e-stand-in-secret', NEXT_TELEMETRY_DISABLED: '1' },
      stdio: 'ignore',
    })
    await waitFor(`${BASE}/sign-in`, Date.now() + 110_000)
  })

  test.afterAll(async () => {
    web?.kill()
    await new Promise((resolve) => (api ? api.close(resolve) : resolve(undefined)))
  })

  test('a goal save sends updatedAt back unchanged; goal_changed reloads and says so', async ({ page }) => {
    let lists = 0
    let sent: Record<string, unknown> | null = null
    await stand(page, 'qaDirector', async (route, method, apiPath) => {
      if (apiPath === '/governance/strategy' && method === 'GET') {
        lists += 1
        await route.fulfill({ json: [GOAL] })
        return true
      }
      if (apiPath === '/kpis') return route.fulfill({ json: [] }).then(() => true)
      if (apiPath === '/governance/strategy/goal-1' && method === 'PUT') {
        sent = route.request().postDataJSON() as Record<string, unknown>
        await route.fulfill({ status: 409, json: { error: 'goal_changed' } })
        return true
      }
      return false
    })
    await page.goto(`${BASE}/governance?tab=strategy`)
    await page.getByRole('button', { name: 'Edit G-1' }).click()
    await page.getByRole('button', { name: 'Save goal' }).click()
    await expect(page.getByText('Someone else changed G-1 after you opened it')).toBeVisible()
    expect(sent).toMatchObject({ updatedAt: NOW, status: 'active' })
    await expect.poll(() => lists).toBeGreaterThan(1)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('deciding a run outside the person’s scope (404) says so and reloads', async ({ page }) => {
    let lists = 0
    await stand(page, 'qaDirector', async (route, method, apiPath) => {
      if (apiPath === '/governance/workflows/templates') return route.fulfill({ json: [] }).then(() => true)
      if (apiPath === '/governance/workflows/runs' && method === 'GET') {
        lists += 1
        return route.fulfill({ json: [RUN] }).then(() => true)
      }
      if (apiPath === '/governance/workflows/runs/run-1/decision') {
        return route.fulfill({ status: 404, json: { error: 'not_found' } }).then(() => true)
      }
      return false
    })
    await page.goto(`${BASE}/governance?tab=workflows`)
    await page.getByRole('button', { name: 'Approve step' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Approve step' }).click()
    await expect(page.getByText('This record is not in your scope, or it no longer exists.')).toBeVisible()
    await expect.poll(() => lists).toBeGreaterThan(1)
  })

  test('the assistant says how many minutes to wait when rate limited', async ({ page }) => {
    await stand(page, 'qaDirector', async (route, _method, apiPath) => {
      if (apiPath !== '/assistant/ask') return false
      await route.fulfill({ status: 429, headers: { 'retry-after': '3600' }, json: { error: 'rate_limited' } })
      return true
    })
    await page.goto(`${BASE}/governance`)
    await page.getByRole('button', { name: 'AI Assistant' }).first().click()
    await page.getByLabel('Your question').fill('Which documents show the plan was approved?')
    await page.getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Try again in 60 minutes.' })).toBeVisible()
  })

  test('in Arabic the wait is worded with the Arabic plural', async ({ page }) => {
    await page.context().addCookies([{ name: 'eqms-locale', value: 'ar', url: BASE }])
    await stand(page, 'qaDirector', async (route, _method, apiPath) => {
      if (apiPath !== '/assistant/ask') return false
      await route.fulfill({ status: 429, headers: { 'retry-after': '120' }, json: { error: 'rate_limited' } })
      return true
    })
    await page.goto(`${BASE}/governance`)
    await page.getByRole('button', { name: 'المساعد الذكي' }).first().click()
    await page.locator('#assistant-question').fill('ما الوثائق التي تثبت اعتماد الخطة؟')
    await page.locator('#assistant-question').press('Enter')
    await expect(page.getByRole('alert').filter({ hasText: 'حاول مرة أخرى بعد دقيقتين.' })).toBeVisible()
  })

  async function outcomes(page: Page, role: Role, extra: Handler = () => false) {
    await stand(page, role, async (route, method, apiPath) => {
      if (await extra(route, method, apiPath)) return true
      if (apiPath === '/programs') return route.fulfill({ json: [{ id: 'prog-1', code: 'BSCS', name: 'Computer Science', courseCount: 1 }] }).then(() => true)
      if (apiPath === '/programs/prog-1') return route.fulfill({ json: PROGRAM }).then(() => true)
      if (apiPath === '/courses/course-1/moodle' && method === 'GET') {
        return route.fulfill({ json: { connected: true, linked: false, moodleCourseId: null, shortName: '', linkedBy: '', runs: [] } }).then(() => true)
      }
      return false
    })
    await page.goto(`${BASE}/outcomes`)
  }

  test('Faculty see who links a course to Moodle, not the link form', async ({ page }) => {
    await outcomes(page, 'faculty')
    await page.getByRole('tab', { name: 'Moodle' }).click()
    await expect(page.getByText('A Program Coordinator, Dean or QA Director links a course to Moodle')).toBeVisible()
    await expect(page.getByLabel('Moodle short name')).toHaveCount(0)
  })

  test('a QA Director links; a course already linked elsewhere is explained', async ({ page }) => {
    await outcomes(page, 'qaDirector', (route, method, apiPath) =>
      apiPath === '/courses/course-1/moodle' && method === 'PUT'
        ? route.fulfill({ status: 409, json: { error: 'moodle_course_already_linked' } }).then(() => true)
        : false,
    )
    await page.getByRole('tab', { name: 'Moodle' }).click()
    await page.locator('#moodle-short-name').fill('CS101-F26')
    await page.getByRole('button', { name: 'Link', exact: true }).click()
    await expect(page.getByText('Another course is already linked to that Moodle course.')).toBeVisible()
  })

  test('changing a mapping on an approved course file says it is locked', async ({ page }) => {
    await outcomes(page, 'qaDirector', (route, method, apiPath) =>
      apiPath === '/clos/clo-1/plos/plo-1' && method === 'PUT'
        ? route.fulfill({ status: 409, json: { error: 'course_file_locked' } }).then(() => true)
        : false,
    )
    await page.getByRole('tab', { name: 'Mapping matrix' }).click()
    await page.getByLabel('CS101 CLO1 contributes to PLO1 at medium strength').selectOption('3')
    await expect(page.getByText('The CS101 course file is approved')).toBeVisible()
  })

  test('a sync on an approved course file shows a failed run in words, not its code', async ({ page }) => {
    const run = { id: 'r-1', source: 'api', status: 'failed', errorCode: 'course_file_locked', rows: 0, students: 0, withoutNumber: 0, skipped: [], requestedBy: 'Test Director', startedAt: NOW }
    let synced = false
    await outcomes(page, 'qaDirector', (route, method, apiPath) => {
      if (apiPath === '/courses/course-1/moodle' && method === 'GET') {
        const linked = { connected: true, linked: true, moodleCourseId: 7, shortName: 'CS101-F26', linkedBy: 'Test Director', runs: synced ? [run] : [] }
        return route.fulfill({ json: linked }).then(() => true)
      }
      if (apiPath === '/courses/course-1/moodle/sync') {
        synced = true
        return route.fulfill({ json: run }).then(() => true)
      }
      return false
    })
    await page.getByRole('tab', { name: 'Moodle' }).click()
    await page.getByRole('button', { name: 'Sync now' }).click()
    const words = 'The course file is approved, so its marks are locked and nothing was imported.'
    await expect(page.getByRole('alert').filter({ hasText: words })).toBeVisible()
    await expect(page.getByTestId('moodle-run')).toContainText(words)
    await expect(page.getByTestId('moodle-run')).not.toContainText('course_file_locked')
  })

  const COURSE_CHAIN = { id: 'tpl-course', name: 'Course review', targetType: 'course', steps: [{ name: 'Dean sign-off', role: 'dean' }], active: true, runs: 0, createdBy: 'Test Director', updatedAt: NOW }
  const OFFERINGS = [
    { id: 'course-1', code: 'CS101', title: 'Programming', term: 'Fall 2026', program: 'Computer Science', instructor: 'Test Faculty', itemsDone: 0, itemsTotal: 8, requiredRemaining: 5, reportStatus: 'none' },
    { id: 'course-2', code: 'CS101', title: 'Programming', term: 'Spring 2027', program: 'Computer Science', instructor: 'Other Faculty', itemsDone: 0, itemsTotal: 8, requiredRemaining: 5, reportStatus: 'none' },
  ]

  async function startCourseChain(page: Page, role: Role, answer: (body: Record<string, unknown>) => { status: number; json: unknown }) {
    const sent: Record<string, unknown>[] = []
    await stand(page, role, async (route, method, apiPath) => {
      if (apiPath === '/governance/workflows/templates') return route.fulfill({ json: [COURSE_CHAIN] }).then(() => true)
      if (apiPath === '/governance/workflows/runs' && method === 'GET') return route.fulfill({ json: [] }).then(() => true)
      if (apiPath === '/course-files') return route.fulfill({ json: OFFERINGS }).then(() => true)
      if (apiPath === '/governance/workflows/runs' && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>
        sent.push(body)
        return route.fulfill(answer(body)).then(() => true)
      }
      return false
    })
    await page.goto(`${BASE}/governance?tab=workflows`)
    await page.getByRole('button', { name: 'Start a workflow' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Record code').fill('cs101')
    await dialog.getByLabel('What is being approved').fill('Course report review')
    return { dialog, sent }
  }

  test('a course code with several offerings shows a picker and sends courseId', async ({ page }) => {
    const { dialog, sent } = await startCourseChain(page, 'qaDirector', () => ({ status: 201, json: { ...RUN, code: 'WF-002' } }))
    const picker = dialog.getByLabel('Offering')
    await expect(picker).toBeVisible()
    await dialog.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(dialog.getByRole('alert')).toHaveText('This course has several offerings; choose one.')
    expect(sent).toHaveLength(0)
    await picker.selectOption({ label: 'Spring 2027 · Computer Science' })
    await dialog.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(page.getByText('WF-002 started.')).toBeVisible()
    expect(sent[0]).toMatchObject({ templateId: 'tpl-course', targetCode: 'cs101', courseId: 'course-2' })
  })

  test('when the API still asks for an offering (422), the picker appears with the message', async ({ page }) => {
    // Faculty change only course-1, so the screen sees one offering; the API counts more and asks for a choice.
    const { dialog, sent } = await startCourseChain(page, 'faculty', (body) =>
      body.courseId ? { status: 201, json: { ...RUN, code: 'WF-003' } } : { status: 422, json: { error: 'course_offering_required', fields: ['courseId'] } },
    )
    await expect(dialog.getByLabel('Offering')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(dialog.getByRole('alert')).toHaveText('This course has several offerings; choose one.')
    await dialog.getByLabel('Offering').selectOption({ label: 'Fall 2026 · Computer Science' })
    await dialog.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(page.getByText('WF-003 started.')).toBeVisible()
    expect(sent.map((body) => body.courseId)).toEqual([undefined, 'course-1'])
  })

  test('in Arabic the offering message is translated', async ({ page }) => {
    await page.context().addCookies([{ name: 'eqms-locale', value: 'ar', url: BASE }])
    await stand(page, 'qaDirector', async (route, method, apiPath) => {
      if (apiPath === '/governance/workflows/templates') return route.fulfill({ json: [COURSE_CHAIN] }).then(() => true)
      if (apiPath === '/governance/workflows/runs' && method === 'GET') return route.fulfill({ json: [] }).then(() => true)
      if (apiPath === '/course-files') return route.fulfill({ json: OFFERINGS }).then(() => true)
      return false
    })
    await page.goto(`${BASE}/governance?tab=workflows`)
    await page.getByRole('button', { name: 'بدء سير عمل' }).click()
    await page.locator('#run-code').fill('CS101')
    await page.locator('#run-title').fill('مراجعة تقرير المقرر')
    await expect(page.locator('#run-offering')).toBeVisible()
    await page.getByRole('dialog').locator('button[type=submit]').click()
    await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('لهذا المقرر عدة شُعب؛ اختر واحدة.')
  })

  // Blank names, titles and Return reasons. The API trims and refuses blank input with 422 naming the field.
  const EVIDENCE_CHAIN = { id: 'tpl-ev', name: 'Evidence approval', targetType: 'evidence', steps: [{ name: 'QA check', role: 'qaDirector' }], active: true, runs: 0, createdBy: 'Test Director', updatedAt: NOW }
  const RISK = {
    id: 'risk-1',
    code: 'R-001',
    title: 'Too few external examiners',
    description: '',
    category: 'academic',
    likelihood: 3,
    impact: 3,
    score: 9,
    level: 'medium',
    ownerName: 'Test Director',
    ownerId: 'u-qaDirector',
    mitigation: '',
    status: 'open',
    reviewOn: null,
    reviewDue: false,
    findings: [],
    createdBy: 'Test Director',
    createdAt: NOW,
    updatedAt: NOW,
  }

  async function workflows(page: Page, extra: Handler, templates: unknown[] = []) {
    const sent: { method: string; path: string; body: Record<string, unknown> }[] = []
    await stand(page, 'qaDirector', async (route, method, apiPath) => {
      if (method !== 'GET' && apiPath.startsWith('/governance')) {
        sent.push({ method, path: apiPath, body: route.request().postDataJSON() as Record<string, unknown> })
      }
      if (await extra(route, method, apiPath)) return true
      if (apiPath === '/governance/workflows/templates' && method === 'GET') return route.fulfill({ json: templates }).then(() => true)
      if (apiPath === '/governance/workflows/runs' && method === 'GET') return route.fulfill({ json: [RUN] }).then(() => true)
      return false
    })
    await page.goto(`${BASE}/governance?tab=workflows`)
    return sent
  }

  test('Return needs a reason: disabled until there is text, and a 422 on the note is worded', async ({ page }) => {
    const sent = await workflows(page, (route, method, apiPath) =>
      apiPath === '/governance/workflows/runs/run-1/decision' && method === 'POST'
        ? route.fulfill({ status: 422, json: { error: 'invalid_request', fields: ['note'] } }).then(() => true)
        : false,
    )
    await page.getByRole('button', { name: 'Return', exact: true }).click()
    const dialog = page.getByRole('dialog')
    const submit = dialog.getByRole('button', { name: 'Return', exact: true })
    await expect(submit).toBeDisabled()
    await dialog.getByLabel('What needs to change').fill('   ')
    await expect(submit).toBeDisabled()
    await dialog.getByLabel('What needs to change').fill('Attach the signed minutes.')
    await expect(submit).toBeEnabled()
    await submit.click()
    await expect(dialog.getByRole('alert')).toHaveText('Give a reason for returning this step.')
    expect(sent.map((call) => call.body)).toEqual([{ decision: 'returned', note: 'Attach the signed minutes.' }])
    await expect(dialog.getByLabel('What needs to change')).toHaveAttribute('aria-invalid', 'true')
  })

  test('in Arabic the Return reason message is translated', async ({ page }) => {
    await page.context().addCookies([{ name: 'eqms-locale', value: 'ar', url: BASE }])
    await workflows(page, (route, method, apiPath) =>
      apiPath === '/governance/workflows/runs/run-1/decision' && method === 'POST'
        ? route.fulfill({ status: 422, json: { error: 'invalid_request', fields: ['note'] } }).then(() => true)
        : false,
    )
    await page.getByRole('button', { name: 'إعادة', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('button[type=submit]')).toBeDisabled()
    await dialog.locator('#run-note').fill('أرفق المحضر الموقّع.')
    await dialog.locator('button[type=submit]').click()
    await expect(dialog.getByRole('alert')).toHaveText('اذكر سبب إرجاع هذه الخطوة.')
  })

  test('a chain name or step of only spaces is refused at the field; a 422 on a step marks that step', async ({ page }) => {
    const sent = await workflows(page, (route, method, apiPath) =>
      apiPath === '/governance/workflows/templates' && method === 'POST'
        ? route.fulfill({ status: 422, json: { error: 'invalid_request', fields: ['steps.0.name'] } }).then(() => true)
        : false,
    )
    await page.getByRole('button', { name: 'Add approval chain' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name').fill('   ')
    await dialog.getByLabel('1. Step').fill('Dean sign-off')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Give the chain a name.')
    expect(sent).toHaveLength(0)
    await dialog.getByLabel('Name').fill('  Policy approval  ')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Every step needs a name.')
    await expect(dialog.getByLabel('1. Step')).toHaveAttribute('aria-invalid', 'true')
    expect(sent[0].body).toMatchObject({ name: 'Policy approval', steps: [{ name: 'Dean sign-off', role: 'qaDirector' }] })
  })

  test('starting a run: a blank title is refused at the field, and so is a 422 on the title', async ({ page }) => {
    const chain = { ...COURSE_CHAIN, id: 'tpl-other', name: 'Policy approval', targetType: 'other' }
    const sent = await workflows(
      page,
      (route, method, apiPath) =>
        apiPath === '/governance/workflows/runs' && method === 'POST'
          ? route.fulfill({ status: 422, json: { error: 'invalid_request', fields: ['title'] } }).then(() => true)
          : false,
      [chain],
    )
    await page.getByRole('button', { name: 'Start a workflow' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('What is being approved').fill('    ')
    await dialog.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Say what is being approved.')
    expect(sent).toHaveLength(0)
    await dialog.getByLabel('What is being approved').fill(' Grading policy ')
    await dialog.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Say what is being approved.')
    expect(sent[0].body).toMatchObject({ templateId: 'tpl-other', title: 'Grading policy' })
  })

  test('evidence outside the person’s scope (404 target_not_found) reads as "no record with this code"', async ({ page }) => {
    let lists = 0
    await workflows(
      page,
      (route, method, apiPath) => {
        if (apiPath === '/governance/workflows/runs' && method === 'GET') lists += 1
        return apiPath === '/governance/workflows/runs' && method === 'POST'
          ? route.fulfill({ status: 404, json: { error: 'target_not_found' } }).then(() => true)
          : false
      },
      [EVIDENCE_CHAIN],
    )
    await page.getByRole('button', { name: 'Start a workflow' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Record code').fill('EV-404')
    await dialog.getByLabel('What is being approved').fill('Lab safety evidence')
    await dialog.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(dialog.getByRole('alert')).toHaveText('No record of that type has this code.')
    await expect(page.getByText('This record is not in your scope, or it no longer exists.')).toHaveCount(0)
    expect(lists).toBe(1) // not treated as a stale screen
  })

  async function risks(page: Page, answer: (method: string) => { status: number; json: unknown } | null) {
    const sent: { method: string; body: Record<string, unknown> }[] = []
    await stand(page, 'qaDirector', async (route, method, apiPath) => {
      if (['/findings', '/actions', '/audits'].includes(apiPath)) return route.fulfill({ json: [] }).then(() => true)
      if (apiPath === '/risks' && method === 'GET') return route.fulfill({ json: [RISK] }).then(() => true)
      if (apiPath.startsWith('/risks') && method !== 'GET') {
        sent.push({ method, body: route.request().postDataJSON() as Record<string, unknown> })
        const reply = answer(method)
        if (reply) return route.fulfill(reply).then(() => true)
      }
      return false
    })
    await page.goto(`${BASE}/audits?tab=risks`)
    return sent
  }

  test('a new risk with a blank title is refused at the field; a 422 on the title is too', async ({ page }) => {
    const sent = await risks(page, () => ({ status: 422, json: { error: 'invalid_request', fields: ['title'] } }))
    await page.getByRole('button', { name: 'Add risk' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Owner').selectOption('u-qaDirector')
    await dialog.getByRole('button', { name: 'Save risk' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Give the risk a title.')
    await dialog.getByLabel('Risk', { exact: true }).fill('   ')
    await dialog.getByRole('button', { name: 'Save risk' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Give the risk a title.')
    expect(sent).toHaveLength(0)
    await dialog.getByLabel('Risk', { exact: true }).fill('  Lab equipment ageing  ')
    await dialog.getByRole('button', { name: 'Save risk' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Give the risk a title.')
    expect(sent).toMatchObject([{ method: 'POST', body: { title: 'Lab equipment ageing' } }])
  })

  test('editing a risk: a 422 on the title shows at the field, in Arabic too', async ({ page }) => {
    await page.context().addCookies([{ name: 'eqms-locale', value: 'ar', url: BASE }])
    const sent = await risks(page, (method) => (method === 'PATCH' ? { status: 422, json: { error: 'invalid_request', fields: ['title'] } } : null))
    await page.locator('#risk-list-title').waitFor()
    await page.getByRole('button', { name: 'تعديل R-001' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('#risk-title').fill('\u00a0 ')
    await dialog.locator('button[type=submit]').click()
    await expect(dialog.getByRole('alert')).toHaveText('أعطِ الخطر عنواناً.')
    expect(sent).toHaveLength(0)
    await dialog.locator('#risk-title').fill('نقص الممتحنين الخارجيين')
    await dialog.locator('button[type=submit]').click()
    await expect(dialog.getByRole('alert')).toHaveText('أعطِ الخطر عنواناً.')
    expect(sent[0]).toMatchObject({ method: 'PATCH', body: { title: 'نقص الممتحنين الخارجيين' } })
  })
})
