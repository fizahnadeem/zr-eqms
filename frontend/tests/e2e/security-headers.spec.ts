import { expect, test } from './fixtures'

// Security review (phase 9): pages and the API proxy carry the security headers, and pages still work under the
// Content-Security-Policy (no violations reported while a page loads and hydrates).
test.describe('security headers (phase 9)', () => {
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

  test('the dashboard loads without CSP violations', async ({ page }) => {
    const violations: string[] = []
    page.on('console', (message) => {
      if (/Content Security Policy|Content-Security-Policy/i.test(message.text())) violations.push(message.text())
    })
    await page.goto('/dashboard')
    await expect(page.getByRole('main')).toBeVisible()
    expect(violations).toEqual([])
  })
})
