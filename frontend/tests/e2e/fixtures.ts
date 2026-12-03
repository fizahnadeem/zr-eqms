import { test as base, expect, type Page } from '@playwright/test'
import type { RoleId } from '@/lib/permissions'

export const STORE_KEY = 'eqms.store.v2'

export const APP_ROUTES = [
  '/dashboard',
  '/accreditation',
  '/accreditation/hec-psg-2023',
  '/accreditation/hec-psg-2023/HEC-1.1',
  '/outcomes',
  '/academics',
  '/course-files',
  '/surveys',
  '/kpis',
  '/audits',
  '/evidence',
  '/governance',
  '/admin',
  '/vendors',
  '/settings',
] as const

export const PUBLIC_ROUTES = ['/sign-in', '/transparency', '/respond/grad-exit-2026'] as const

/** Fails the test on any uncaught page error or console error (hydration mismatches included). */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
      page.on('console', (message) => {
        // Expected HTTP errors (404 page, 422 validation) are asserted by the tests themselves.
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
          errors.push(`console: ${message.text()}`)
        }
      })
      await use(errors)
      expect(errors, 'browser errors').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

/** Seeds the persisted demo store before any page script runs. */
export async function seedStore(page: Page, patch: { role?: RoleId } & Record<string, unknown>) {
  await page.addInitScript(
    ([key, value]) => {
      if (!window.sessionStorage.getItem('seeded')) {
        window.localStorage.setItem(key, value)
        window.sessionStorage.setItem('seeded', '1')
      }
    },
    [STORE_KEY, JSON.stringify(patch)] as const,
  )
}

export async function useArabic(page: Page) {
  await page.context().addCookies([{ name: 'eqms-locale', value: 'ar', url: 'http://localhost:3100' }])
}

export async function switchRole(page: Page, role: RoleId) {
  await page.getByLabel('Demo role').selectOption(role)
}
