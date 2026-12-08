import { expect, test } from './fixtures'

test.describe('public pricing (COM-1)', () => {
  test('three plans that grow, each quoted by email, with no prices published', async ({ page }) => {
    await page.goto('/pricing')
    await expect(page.getByRole('heading', { level: 1, name: 'Plans' })).toBeVisible()
    for (const plan of ['basic', 'pro', 'enterprise']) {
      const card = page.getByTestId(`plan-${plan}`)
      await expect(card.getByRole('link', { name: 'Ask for a quote' })).toHaveAttribute('href', /^mailto:info@zircomium\.com/)
    }
    await expect(page.getByTestId('plan-basic')).toContainText('25')
    await expect(page.getByTestId('plan-enterprise')).toContainText('No limit')
    await expect(page.getByTestId('plan-pro')).toContainText('Not included: Single sign-on')
    await expect(page.locator('main')).not.toContainText(/[$£€]|\bUSD\b|\bSAR\b/)
  })
})
