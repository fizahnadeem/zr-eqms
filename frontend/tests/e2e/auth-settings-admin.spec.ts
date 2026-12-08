import type { Page } from '@playwright/test'
import { daysFromToday, expect, seedStore, shownDate, test, uploadEvidence } from './fixtures'

test.describe('sign-in (AUTH-1)', () => {
  test('validates the email and confirms a single-use link was sent', async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await expect(page.locator('#sign-in-email-error')).toHaveText('Enter a valid email address.')
    await page.getByLabel('Work email').fill('qa.director@example.edu')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await expect(page.getByText('Check your email')).toBeVisible()
    await expect(page.getByText(/works once and expires after 15 minutes/)).toBeVisible()
    await page.getByRole('link', { name: 'Open the demo workspace' }).click()
    await expect(page).toHaveURL(/\/dashboard$/)
  })

  test('asks the API for a link and shows its expiry', async ({ page }) => {
    let sent: unknown
    await page.route('**/api/v1/auth/link', async (route) => {
      sent = route.request().postDataJSON()
      await route.fulfill({ status: 202, json: { linkMinutes: 10 } })
    })
    await page.goto('/sign-in')
    await page.getByLabel('Work email').fill('qa.director@example.edu')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await expect(page.getByText(/works once and expires after 10 minutes/)).toBeVisible()
    expect(sent).toEqual({ email: 'qa.director@example.edu' })
  })

  test('says so when there are too many attempts', async ({ page }) => {
    await page.route('**/api/v1/auth/link', (route) => route.fulfill({ status: 429, json: { error: 'rate_limited' } }))
    await page.goto('/sign-in')
    await page.getByLabel('Work email').fill('qa.director@example.edu')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await expect(page.locator('#sign-in-email-error')).toHaveText('Too many attempts. Wait a few minutes and try again.')
  })

  test('redeems the link from the URL fragment and clears it', async ({ page }) => {
    let token: unknown
    await page.route('**/api/v1/auth/verify', async (route) => {
      token = (route.request().postDataJSON() as { token: string }).token
      await route.fulfill({ status: 200, json: { csrfToken: 'c' } })
    })
    await page.goto('/sign-in/verify#token=abc123')
    await expect(page).toHaveURL(/\/dashboard$/)
    expect(token).toBe('abc123')
  })

  test('an invalid or used link offers a new one', async ({ page }) => {
    await page.route('**/api/v1/auth/verify', (route) => route.fulfill({ status: 400, json: { error: 'link_invalid' } }))
    await page.goto('/sign-in/verify#token=used')
    await expect(page.getByRole('heading', { name: 'This link cannot be used' })).toBeVisible()
    await expect(page).toHaveURL(/\/sign-in\/verify$/)
    await page.getByRole('link', { name: 'Request a new link' }).click()
    await expect(page).toHaveURL(/\/sign-in$/)
  })

  test('a verify page without a token fails without calling the API', async ({ page }) => {
    let called = false
    await page.route('**/api/v1/auth/verify', (route) => {
      called = true
      return route.abort()
    })
    await page.goto('/sign-in/verify')
    await expect(page.getByRole('heading', { name: 'This link cannot be used' })).toBeVisible()
    expect(called).toBe(false)
  })
})

test.describe('university sign-in (AUTH-3)', () => {
  const discovered = (mode: 'optional' | 'required') => ({
    status: 200,
    json: { sso: { mode, startUrl: '/api/v1/auth/sso/start?domain=example.edu' } },
  })

  test('a configured domain offers the university sign-in and an emailed link instead', async ({ page }) => {
    let asked: unknown
    await page.route('**/api/v1/auth/sso/discover', async (route) => {
      asked = route.request().postDataJSON()
      await route.fulfill(discovered('optional'))
    })
    await page.route('**/api/v1/auth/link', (route) => route.fulfill({ status: 202, json: { linkMinutes: 15 } }))
    await page.goto('/sign-in')
    await page.getByLabel('Work email').fill('lecturer@example.edu')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    expect(asked).toEqual({ email: 'lecturer@example.edu' })
    await expect(page.getByRole('link', { name: 'Continue with your university sign-in' })).toHaveAttribute(
      'href',
      '/api/v1/auth/sso/start?domain=example.edu',
    )
    // No provider is named: the page does not claim which ones work.
    await expect(page.getByText(/Entra|Google|Microsoft/)).toHaveCount(0)
    await page.getByRole('button', { name: 'Email me a link instead' }).click()
    await expect(page.getByText('Check your email')).toBeVisible()
  })

  test('Required mode keeps the emailed link for administrators and external reviewers', async ({ page }) => {
    await page.route('**/api/v1/auth/sso/discover', (route) => route.fulfill(discovered('required')))
    await page.goto('/sign-in')
    await page.getByLabel('Work email').fill('qa.director@example.edu')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await expect(page.getByRole('button', { name: 'Administrators and external reviewers: email me a link' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Email me a link instead' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Use a different email' }).click()
    await expect(page.getByLabel('Work email')).toBeVisible()
  })

  test('an unconfigured domain sends the link straight away', async ({ page }) => {
    await page.route('**/api/v1/auth/sso/discover', (route) => route.fulfill({ status: 200, json: { sso: null } }))
    await page.route('**/api/v1/auth/link', (route) => route.fulfill({ status: 202, json: { linkMinutes: 15 } }))
    await page.goto('/sign-in')
    await page.getByLabel('Work email').fill('someone@elsewhere.edu')
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
    await expect(page.getByText('Check your email')).toBeVisible()
  })

  test('the refusal page explains an unverified email and says nothing about accounts otherwise', async ({ page }) => {
    await page.goto('/sign-in/sso-refused?reason=unverified')
    await expect(page.getByRole('heading', { name: 'University sign-in did not work' })).toBeVisible()
    await expect(page.getByText(/did not confirm that this email address belongs to you/)).toBeVisible()
    await page.goto('/sign-in/sso-refused?reason=no_invitation')
    await expect(page.locator('[data-reason]')).toHaveAttribute('data-reason', 'generic')
    await page.getByRole('link', { name: 'Back to sign-in' }).click()
    await expect(page).toHaveURL(/\/sign-in$/)
  })
})

// The app ships no users: tests that need one invite it through the screen.
async function inviteUser(page: Page, name: string, email: string) {
  await page.goto('/admin')
  await page.getByRole('button', { name: 'Invite user' }).click()
  const dialog = page.getByRole('dialog', { name: 'Invite a user' })
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByLabel('Work email').fill(email)
  await dialog.getByLabel('Role').selectOption('faculty')
  await dialog.getByRole('button', { name: 'Send invitation' }).click()
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible()
}

test.describe('settings (EVD-3) and administration (AUTH-2)', () => {
  test('delete my data needs confirmation and promises 7 days', async ({ page }) => {
    await page.goto('/settings')
    await page.getByRole('tab', { name: 'Privacy and data' }).click()
    await page.getByRole('button', { name: 'Request deletion' }).click()
    await page.getByRole('button', { name: 'Yes, request deletion' }).click()
    await expect(
      page.getByText(`Deletion requested on ${shownDate(daysFromToday(0))}. It will be complete by ${shownDate(daysFromToday(7))}.`),
    ).toBeVisible()
  })

  test('reset demo data clears this browser back to empty', async ({ page }) => {
    await uploadEvidence(page, { title: 'Temporary record' })
    await expect(page.getByText('1 documents')).toBeVisible()
    await page.goto('/settings')
    await page.getByRole('tab', { name: 'Privacy and data' }).click()
    await page.getByRole('button', { name: 'Reset demo data' }).click()
    await page.goto('/evidence')
    await expect(page.getByText('0 documents')).toBeVisible()
  })

  test('roles matrix lists all six roles and their rights', async ({ page }) => {
    await page.goto('/settings')
    await page.getByRole('tab', { name: 'Roles and access' }).click()
    await expect(page.getByRole('row')).toHaveCount(7)
    await expect(page.getByRole('row', { name: /University admin/ })).toContainText('No')
  })

  test('administration is limited to QA Directors and University Admins', async ({ page }) => {
    await seedStore(page, { role: 'dean' })
    await page.goto('/admin')
    await expect(page.getByText(/Administration is limited to QA Directors and University Admins/)).toBeVisible()
    await page.getByLabel('Demo role').selectOption('universityAdmin')
    await expect(page.getByRole('tab', { name: 'Users' })).toBeVisible()
  })

  test('role changes are audited and exports are logged', async ({ page }) => {
    await inviteUser(page, 'Lina Test', 'lina.test@example.edu')
    await page.getByLabel('Role: Lina Test').selectOption('programCoordinator')
    await page.getByRole('tab', { name: 'Exports' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('row', { name: /Users/ }).getByRole('button', { name: 'Download CSV' }).click()
    expect((await download).suggestedFilename()).toBe('users.csv')
    await page.getByRole('tab', { name: 'Audit log' }).click()
    await expect(page.getByRole('row').filter({ hasText: 'Changed role' }).filter({ hasText: 'Lina Test' })).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: 'Exported records' }).first()).toBeVisible()
  })

  test('administrators invite users with validation, and the invitation is audited', async ({ page }) => {
    await page.goto('/admin')
    await page.getByRole('button', { name: 'Invite user' }).click()
    const dialog = page.getByRole('dialog', { name: 'Invite a user' })
    await dialog.getByRole('button', { name: 'Send invitation' }).click()
    await expect(dialog.locator('#invite-name-error')).toHaveText('Enter a name.')
    await expect(dialog.locator('#invite-email-error')).toHaveText('Enter a valid email address.')
    await dialog.getByLabel('Name').fill('Dr. Test Person')
    await dialog.getByLabel('Work email').fill('Test.Person@Example.edu')
    await dialog.getByLabel('Role').selectOption('dean')
    await dialog.getByRole('button', { name: 'Send invitation' }).click()
    await expect(page.getByText('Invitation sent to test.person@example.edu.')).toBeVisible()
    const row = page.getByRole('row', { name: /Dr. Test Person/ })
    await expect(row).toContainText('Invited')
    await page.getByRole('tab', { name: 'Audit log' }).click()
    await expect(page.getByRole('row').filter({ hasText: 'Invited user' }).filter({ hasText: 'Dr. Test Person' })).toBeVisible()
  })

  test('suspending and reactivating an account are audited', async ({ page }) => {
    await inviteUser(page, 'Dr. Lina Haddad', 'lina.haddad@example.edu')
    await page.getByRole('button', { name: 'Suspend Dr. Lina Haddad' }).click()
    await expect(page.getByRole('row', { name: /Dr. Lina Haddad/ })).toContainText('Suspended')
    await page.getByRole('button', { name: 'Reactivate Dr. Lina Haddad' }).click()
    await expect(page.getByRole('row', { name: /Dr. Lina Haddad/ })).toContainText('Active')
    await page.getByRole('tab', { name: 'Audit log' }).click()
    await expect(page.getByRole('row').filter({ hasText: 'Suspended account' }).filter({ hasText: 'Dr. Lina Haddad' })).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: 'Reactivated account' }).filter({ hasText: 'Dr. Lina Haddad' })).toBeVisible()
  })
})
