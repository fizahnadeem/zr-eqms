import { expect, test } from './fixtures'

const scriptSources = (policy: string) => policy.split(';').find((part) => part.trim().startsWith('script-src')) ?? ''

// Security review (phase 9; nonce-based policy since phase 11, O-2): pages and the API proxy carry the security
// headers, and pages still work under the Content-Security-Policy (no violations while a page loads and hydrates).
test.describe('security headers (phase 9, O-2)', () => {
  for (const path of ['/sign-in', '/api/health']) {
    test(`${path} sends the security headers`, async ({ request }) => {
      const headers = (await request.get(path)).headers()
      expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
      expect(headers['content-security-policy']).toContain("object-src 'none'")
      expect(headers['content-security-policy']).not.toContain('unsafe-eval')
      expect(headers['x-content-type-options']).toBe('nosniff')
      expect(headers['x-frame-options']).toBe('DENY')
      expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
      expect(headers['x-powered-by']).toBeUndefined()
    })
  }

  test('pages allow only scripts with a fresh nonce; inline scripts without it do not run', async ({ request }) => {
    const first = (await request.get('/sign-in')).headers()['content-security-policy']
    const second = (await request.get('/sign-in')).headers()['content-security-policy']
    const nonce = /'nonce-([^']+)'/.exec(scriptSources(first))?.[1]
    expect(nonce, first).toBeTruthy()
    expect(scriptSources(first)).toContain("'strict-dynamic'")
    expect(scriptSources(first)).not.toContain('unsafe-inline')
    expect(second).not.toContain(`'nonce-${nonce}'`)
  })

  test('the API answers with a policy that allows nothing', async ({ request }) => {
    expect((await request.get('/api/health')).headers()['content-security-policy']).toContain("default-src 'none'")
  })

  test('every script in a page carries the nonce from its policy', async ({ page }) => {
    const response = await page.goto('/sign-in')
    const nonce = /'nonce-([^']+)'/.exec(response?.headers()['content-security-policy'] ?? '')?.[1]
    const scripts = await page.locator('script').evaluateAll((nodes) => nodes.map((node) => (node as HTMLScriptElement).nonce))
    expect(scripts.length).toBeGreaterThan(0)
    expect(scripts.every((value) => value === nonce)).toBe(true)
  })

  for (const path of ['/dashboard', '/sign-in', '/pricing', '/settings']) {
    test(`${path} loads and hydrates without CSP violations`, async ({ page }) => {
      const violations: string[] = []
      page.on('console', (message) => {
        if (/Content Security Policy|Content-Security-Policy/i.test(message.text())) violations.push(message.text())
      })
      await page.goto(path)
      await expect(page.locator('body')).toBeVisible()
      await page.waitForLoadState('networkidle')
      expect(violations).toEqual([])
    })
  }
})
