import { expect, test } from './fixtures'

test.describe('dashboard (design 5.6: readiness, attention list, trends, deadlines)', () => {
  test('shows every dashboard section', async ({ page }) => {
    await page.goto('/dashboard')
    for (const title of [
      'Accreditation readiness',
      'Needs your attention',
      'PLO attainment trend',
      'Program comparison',
      'Upcoming deadlines and visits',
      'AI insights',
    ]) {
      // Card titles only: chart tables repeat the title in their caption.
      await expect(page.locator('[data-slot="card-title"]').filter({ hasText: new RegExp(`^${title}$`) })).toBeVisible()
    }
    await expect(page.getByText('Al Noor University · Main campus · 2026 to 2027')).toBeVisible()
  })

  test('readiness follows the selected framework', async ({ page }) => {
    await page.goto('/dashboard')
    await expect(page.getByText('2 of 6 criteria met')).toBeVisible()
    await page.getByLabel('Framework').selectOption('ncaaa')
    await expect(page.getByText('2 of 5 criteria met')).toBeVisible()
  })

  test('AI insights cite their source and need a human decision', async ({ page }) => {
    await page.goto('/dashboard')
    const insights = page.getByRole('listitem').filter({ hasText: 'PLO3 attainment fell below target' })
    await expect(insights.getByRole('link', { name: /EV-006/ })).toHaveAttribute('href', '/evidence?id=EV-006')
    await insights.getByRole('button', { name: 'Accept' }).click()
    await expect(insights.getByText('Accepted')).toBeVisible()
  })

  test('marking an overdue action done removes it', async ({ page }) => {
    await page.goto('/dashboard')
    const action = page.getByRole('listitem').filter({ hasText: 'Upload Q2 council minutes' })
    await action.getByRole('button', { name: 'Mark done' }).click()
    await expect(action).toHaveCount(0)
  })

  test('topbar context persists and notifications link to records', async ({ page }) => {
    await page.goto('/dashboard')
    await page.getByLabel('University').selectOption('Gulf Future University')
    await page.reload()
    await expect(page.getByText(/Gulf Future University · Main campus/)).toBeVisible()
    await page.getByRole('button', { name: 'Notifications' }).click()
    await page.getByRole('link', { name: /EV-003 Laboratory safety certificate expired/ }).click()
    await expect(page).toHaveURL(/\/evidence\?id=EV-003/)
  })
})
