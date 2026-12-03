import { APP_ROUTES, PUBLIC_ROUTES, expect, test, useArabic } from './fixtures'

test.describe('every route renders (phase 1 exit: all routes reviewed)', () => {
  for (const route of [...APP_ROUTES, ...PUBLIC_ROUTES]) {
    test(`${route} in English, light`, async ({ page }) => {
      const response = await page.goto(route)
      expect(response?.status()).toBe(200)
      await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    })
  }

  for (const route of [...APP_ROUTES, '/sign-in', '/transparency']) {
    test(`${route} in Arabic, dark, right-to-left`, async ({ page }) => {
      await useArabic(page)
      await page.emulateMedia({ colorScheme: 'dark' })
      await page.goto(route)
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
      await expect(page.locator('html')).toHaveClass(/dark/)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    })
  }

  test('unknown routes show the not-found page', async ({ page }) => {
    const response = await page.goto('/no-such-page')
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  })

  test('the root redirects to the dashboard', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('sample data is labelled on every app screen (rule 3.2.9, design 5.9)', async ({ page }) => {
    for (const route of APP_ROUTES) {
      await page.goto(route)
      await expect(page.getByRole('note').first(), route).toBeVisible()
    }
  })
})
