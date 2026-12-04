import { expect, test } from './fixtures'

// Surveys, KPIs, audits and the self-study are live-only (phase 8). Without a backend session the screens say so;
// the closing-the-loop flow runs against the stack in scripts/stack-loop-check.mjs, and the builder and KPI
// calculations in tests/unit/quality.spec.ts.
test.describe('quality operations (SUR-1, KPI-1, AUD-1)', () => {
  test('surveys, KPIs and audits ask the person to sign in, with no sample records', async ({ page }) => {
    await page.goto('/surveys')
    await expect(page.getByText('Sign in to see your surveys')).toBeVisible()
    await page.goto('/kpis')
    await expect(page.getByText('Sign in to see your KPIs')).toBeVisible()
    await page.goto('/audits')
    await expect(page.getByText('Sign in to see audits and actions')).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Risk register' })).toHaveCount(0)
  })

  test('a response link for a survey that does not exist is not found', async ({ page, request }) => {
    await page.goto('/respond/any-survey')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    await page.goto('/respond/not%20a%20token')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    // The old frontend-only response route is gone; answers go to the API.
    const response = await request.post('/api/surveys/any-survey/responses', { data: { answers: {} } })
    expect(response.status()).toBe(404)
  })
})
