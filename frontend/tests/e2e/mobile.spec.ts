import { APP_ROUTES, expect, test, useArabic } from './fixtures'

test.describe('works from 360px width (NFR 1.5)', () => {
  for (const route of APP_ROUTES) {
    test(`@mobile ${route} has no horizontal page overflow`, async ({ page }) => {
      await page.goto(route)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow).toBeLessThanOrEqual(1)
    })
  }

  test('@mobile navigation opens from the menu button and mirrors in Arabic', async ({ page }) => {
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'Primary navigation' }).click()
    const sheet = page.getByRole('dialog')
    expect((await sheet.boundingBox())?.x).toBeLessThan(5)
    await sheet.getByRole('link', { name: 'Evidence Library' }).click()
    await expect(page).toHaveURL(/\/evidence$/)

    await useArabic(page)
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'التنقل الرئيسي' }).click()
    const box = await page.getByRole('dialog').boundingBox()
    expect(box && box.x + box.width).toBeGreaterThan(355)
  })
})
