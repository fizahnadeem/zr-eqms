import { test as base, expect, type Page } from '@playwright/test'
import type { RoleId } from '@/lib/permissions'

export const STORE_KEY = 'eqms.store.v3'

export const APP_ROUTES = [
  '/dashboard',
  '/accreditation',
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

export const PUBLIC_ROUTES = ['/sign-in', '/transparency'] as const

/** Screens whose module has no data source yet: they show the shared empty state (no sample records ship). */
export const NOT_CONNECTED_ROUTES = ['/dashboard', '/outcomes', '/academics', '/course-files', '/surveys', '/kpis', '/audits', '/governance', '/vendors'] as const
export const NOT_CONNECTED = 'This module is not connected to a data source yet.'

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

export const PDF = { name: 'quality-policy.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') }

/**
 * Uploads one evidence document through the screen in demo mode and waits until it is processed. The app ships no
 * records, so tests that need evidence make their own.
 */
export async function uploadEvidence(
  page: Page,
  { title, owner = 'QA Office', expiresOn, file = PDF }: { title: string; owner?: string; expiresOn?: string; file?: typeof PDF },
) {
  if (!page.url().endsWith('/evidence')) await page.goto('/evidence')
  await page.getByRole('button', { name: 'Upload evidence' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('File').setInputFiles(file)
  await dialog.getByLabel('Document title').fill(title)
  await dialog.getByLabel('Program').fill('BS Computer Science')
  await dialog.getByLabel('Owner').fill(owner)
  if (expiresOn) await dialog.getByLabel('Expiry date (optional)').fill(expiresOn)
  await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()
  await expect(page.getByLabel(title).getByText('Ready')).toBeVisible({ timeout: 5000 })
}

/** A date this many days from today (YYYY-MM-DD, UTC), so expiry tests hold on any day. */
export function daysFromToday(days: number): string {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** How the app shows a date in English (lib/format.ts). */
export function shownDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${isoDate}T00:00:00Z`))
}
