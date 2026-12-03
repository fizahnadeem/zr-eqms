import AxeBuilder from '@axe-core/playwright'
import { APP_ROUTES, PUBLIC_ROUTES, expect, test, useArabic } from './fixtures'

// WCAG AA (NFR 1.5, design 5.10), checked in both themes and both languages.
const VARIANTS = [
  { name: 'en light', arabic: false, scheme: 'light' as const },
  { name: 'ar dark', arabic: true, scheme: 'dark' as const },
]

for (const variant of VARIANTS) {
  test.describe(`WCAG 2.1 AA (${variant.name})`, () => {
    for (const route of [...APP_ROUTES, ...PUBLIC_ROUTES]) {
      test(route, async ({ page }) => {
        if (variant.arabic) await useArabic(page)
        await page.emulateMedia({ colorScheme: variant.scheme })
        await page.goto(route)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
        const summary = results.violations.map((violation) => ({
          id: violation.id,
          nodes: violation.nodes.slice(0, 3).map((node) => node.target.join(' ')),
        }))
        expect(summary).toEqual([])
      })
    }
  })
}
