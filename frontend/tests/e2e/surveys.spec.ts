import { expect, test } from './fixtures'

test.describe('surveys (SUR-1)', () => {
  test('@mobile a respondent answers in Urdu, right-to-left, on a phone-sized screen', async ({ page }) => {
    await page.goto('/respond/grad-exit-2026')
    await page.getByRole('button', { name: 'اردو' }).click()
    await expect(page.locator('main')).toHaveAttribute('dir', 'rtl')
    await expect(page.locator('main')).toHaveAttribute('lang', 'ur')
    const submit = page.getByRole('button').last()
    await submit.click()
    await expect(page.locator('main').getByRole('alert').first()).toBeVisible()
    for (const group of await page.getByRole('group').all()) {
      // Respondents tap the visible option, not the hidden input.
      const option = group.locator('label').filter({ has: page.getByRole('radio') }).first()
      if (await option.count()) {
        await option.click()
        await expect(group.getByRole('radio').first()).toBeChecked()
      }
    }
    await submit.click()
    await expect(page.getByRole('status')).toBeVisible()
  })

  test('closed surveys refuse responses', async ({ page }) => {
    await page.goto('/respond/employer-satisfaction-2025')
    await expect(page.getByText('This survey is closed')).toBeVisible()
  })

  test('the response API validates answers', async ({ request }) => {
    const invalid = await request.post('/api/surveys/grad-exit-2026/responses', { data: { answers: {} } })
    expect(invalid.status()).toBe(422)
    expect((await invalid.json()).error).toBe('invalid_answers')
    const closed = await request.post('/api/surveys/employer-satisfaction-2025/responses', { data: { answers: {} } })
    expect(closed.status()).toBe(404)
  })

  test('staff see builder, distribution and responses', async ({ page }) => {
    await page.goto('/surveys')
    for (const tab of ['Builder', 'Distribution', 'Responses']) {
      await page.getByRole('tab', { name: tab }).click()
      await expect(page.getByRole('tabpanel')).toBeVisible()
    }
  })
})
