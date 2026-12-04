import { expect, test } from './fixtures'

// Frameworks, criteria, verdicts and reviews are the university's own records, from the API when signed in. The
// live flow (import, evaluate, verified quotes, review) is covered by api/tests/test_evaluation.py and
// frontend/scripts/stack-ai-check.mjs; quote checking by tests/unit/accreditation.spec.ts.
test.describe('accreditation (ACC-1, ACC-2, AI-2, AI-3)', () => {
  test('without a session there are no frameworks: the page asks to sign in', async ({ page }) => {
    await page.goto('/accreditation')
    await expect(page.getByRole('heading', { level: 1, name: 'Accreditation' })).toBeVisible()
    await expect(page.getByText('Sign in to see your frameworks')).toBeVisible()
    await expect(page.getByRole('link', { name: /Open framework/ })).toHaveCount(0)
  })

  test('framework and criterion pages need a session and a real framework', async ({ page }) => {
    for (const route of ['/accreditation/00000000-0000-4000-8000-000000000000', '/accreditation/hec-psg-2023/HEC-1.1']) {
      await page.goto(route)
      await expect(page.getByRole('heading', { name: 'Page not found' }), route).toBeVisible()
    }
  })
})
