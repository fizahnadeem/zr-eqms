import { APP_ROUTES, NOT_CONNECTED, NOT_CONNECTED_ROUTES, PUBLIC_ROUTES, expect, test, useArabic } from './fixtures'

test.describe('every route renders (phase 1 exit: all routes reviewed)', () => {
  for (const route of [...APP_ROUTES, ...PUBLIC_ROUTES]) {
    test(`${route} in English, light`, async ({ page }) => {
      const response = await page.goto(route)
      expect(response?.status()).toBe(200)
      await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    })
  }

  for (const route of [...APP_ROUTES, '/sign-in']) {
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

  test('no sample records ship: modules without a data source say so (rule 3.2.1, 3.2.9)', async ({ page }) => {
    for (const route of NOT_CONNECTED_ROUTES) {
      await page.goto(route)
      await expect(page.getByText(NOT_CONNECTED), route).toBeVisible()
    }
    for (const route of APP_ROUTES) {
      await page.goto(route)
      await expect(page.getByText(/sample data/i), route).toHaveCount(0)
    }
  })

  test('the old global transparency page goes to the plans; unknown university pages are not found (GOV-1)', async ({ page }) => {
    await page.goto('/transparency')
    await expect(page).toHaveURL(/\/pricing$/)
    const response = await page.goto('/transparency/no-such-university')
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  })

  test('sample framework and survey links no longer exist', async ({ page }) => {
    for (const route of ['/accreditation/hec-psg-2023', '/accreditation/hec-psg-2023/HEC-1.1', '/respond/grad-exit-2026']) {
      await page.goto(route)
      await expect(page.getByRole('heading', { name: 'Page not found' }), route).toBeVisible()
    }
  })
})
