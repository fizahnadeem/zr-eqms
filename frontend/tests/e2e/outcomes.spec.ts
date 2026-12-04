import { expect, test } from './fixtures'

// Outcomes and course files are live-only (phase 7). Without a backend session the screens say so; the live
// flows run against the stack in scripts/stack-outcomes-check.mjs, and the calculations in tests/unit/outcomes.spec.ts.
test.describe('outcomes and course files (OBE-1, OBE-2, CRS-1)', () => {
  test('outcomes ask the person to sign in, with no sample programmes', async ({ page }) => {
    await page.goto('/outcomes')
    await expect(page.getByText('Sign in to see your programs')).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Mapping matrix' })).toHaveCount(0)
  })

  test('course files ask the person to sign in, with no sample courses', async ({ page }) => {
    await page.goto('/course-files')
    await expect(page.getByText('Sign in to see your course files')).toBeVisible()
    await page.goto('/course-files/any-id/print')
    await expect(page.getByText('Sign in to see your course files')).toBeVisible()
  })
})
