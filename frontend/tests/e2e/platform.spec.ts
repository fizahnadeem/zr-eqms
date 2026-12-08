import { expect, test } from './fixtures'

// REG-1: the Super Admin console. Its pages need a console session checked on the server, so without an API
// they send you to its sign-in; the sign-in steps are tested here against a mocked API.
test.describe('Super Admin console (REG-1)', () => {
  test('console pages need a Super Admin session', async ({ page }) => {
    for (const path of ['/platform', '/platform/universities', '/platform/regulators', '/platform/activity']) {
      await page.goto(path)
      await expect(page).toHaveURL(/\/platform\/sign-in$/)
    }
    await expect(page.getByRole('heading', { name: 'Super Admin sign-in' })).toBeVisible()
  })

  test('asks for a link with the same answer for any address', async ({ page }) => {
    let sent: unknown
    await page.route('**/api/v1/platform/auth/link', async (route) => {
      sent = route.request().postDataJSON()
      await route.fulfill({ status: 202, json: { linkMinutes: 15 } })
    })
    await page.goto('/platform/sign-in')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await expect(page.locator('#platform-email-error')).toHaveText('Enter a valid email address.')
    await page.getByLabel('Work email').fill('owner@example.test')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await expect(page.getByText('Check your email')).toBeVisible()
    expect(sent).toEqual({ email: 'owner@example.test' })
  })

  test('redeems the link with the authenticator code and clears the fragment', async ({ page }) => {
    let body: unknown
    await page.route('**/api/v1/platform/auth/verify', async (route) => {
      body = route.request().postDataJSON()
      await route.fulfill({ status: 200, json: { adminId: 'a', email: 'owner@example.test', name: 'Owner', csrfToken: 'c' } })
    })
    await page.goto('/platform/sign-in/verify#token=abc123')
    await expect(page).toHaveURL(/\/platform\/sign-in\/verify$/)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.locator('#platform-code-error')).toHaveText('Enter the 6 digits from your authenticator app.')
    await page.getByLabel('Authenticator code').fill('123456')
    await page.getByRole('button', { name: 'Sign in' }).click()
    // Without an API the console's server check sends you back to sign-in; the request is what matters here.
    await expect(page).toHaveURL(/\/platform\/sign-in$/)
    expect(body).toEqual({ token: 'abc123', code: '123456' })
  })

  test('a wrong code or used link offers a new link', async ({ page }) => {
    await page.route('**/api/v1/platform/auth/verify', (route) => route.fulfill({ status: 400, json: { error: 'link_invalid' } }))
    await page.goto('/platform/sign-in/verify#token=used')
    await page.getByLabel('Authenticator code').fill('000000')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText('This link or code cannot be used. Request a new link and try again.')).toBeVisible()
    await page.getByRole('link', { name: 'Request a new link' }).click()
    await expect(page).toHaveURL(/\/platform\/sign-in$/)
  })

  test('the verify page without a link says so', async ({ page }) => {
    await page.goto('/platform/sign-in/verify')
    await expect(page.getByText('This page needs the link from your email.')).toBeVisible()
  })
})
