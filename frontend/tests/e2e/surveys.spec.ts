import { NOT_CONNECTED, expect, test } from './fixtures'

// Surveys get their data source in phase 8. No sample surveys ship, so there is nothing to answer yet.
test.describe('surveys (SUR-1)', () => {
  test('the surveys screen shows the empty state', async ({ page }) => {
    await page.goto('/surveys')
    await expect(page.getByText(NOT_CONNECTED)).toBeVisible()
  })

  test('a response link for a survey that does not exist is not found', async ({ page, request }) => {
    await page.goto('/respond/any-survey')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    const response = await request.post('/api/surveys/any-survey/responses', { data: { answers: {} } })
    expect(response.status()).toBe(404)
  })
})
