import { NOT_CONNECTED, expect, test } from './fixtures'

// Outcomes and course files get their data source in phase 7. Until then the screens say so; the attainment and
// marks calculations are covered by tests/unit/outcomes.spec.ts.
test.describe('outcomes and course files (OBE-1, OBE-2, CRS-1)', () => {
  test('outcomes show the empty state, with no sample programmes or outcomes', async ({ page }) => {
    await page.goto('/outcomes')
    await expect(page.getByText(NOT_CONNECTED)).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Mapping matrix' })).toHaveCount(0)
  })

  test('course files show the empty state, with no sample courses', async ({ page }) => {
    await page.goto('/course-files')
    await expect(page.getByText('No courses are assigned to this program yet.')).toBeVisible()
    await expect(page.getByText(NOT_CONNECTED)).toBeVisible()
  })
})
