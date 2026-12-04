import { daysFromToday, expect, test, uploadEvidence } from './fixtures'

test.describe('dashboard (design 5.6)', () => {
  test('shows the empty state until its modules are connected', async ({ page }) => {
    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
    await expect(page.getByText('This module is not connected to a data source yet.')).toBeVisible()
    await expect(page.locator('[data-slot="card-title"]')).toHaveCount(0)
  })

  test('notifications start empty, then link to expiring evidence', async ({ page }) => {
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'Notifications' }).click()
    await expect(page.getByRole('link', { name: /expired|expires/i })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await uploadEvidence(page, { title: 'Laboratory safety certificate', expiresOn: daysFromToday(-3) })
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'Notifications' }).click()
    await page.getByRole('link', { name: /Laboratory safety certificate/ }).click()
    await expect(page).toHaveURL(/\/evidence\?id=EV-001/)
  })
})
