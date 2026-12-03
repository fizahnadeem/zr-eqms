import { expect, test, useArabic } from './fixtures'

test.describe('app shell (design 5.5, 5.8)', () => {
  test('sidebar is 256px and collapses to 64px', async ({ page }) => {
    await page.goto('/dashboard')
    const sidebar = page.locator('aside').first()
    await expect.poll(async () => (await sidebar.boundingBox())?.width).toBe(256)
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await expect.poll(async () => (await sidebar.boundingBox())?.width).toBe(64)
  })

  test('Ctrl+K opens the command palette and navigates', async ({ page }) => {
    await page.goto('/dashboard')
    await page.keyboard.press('Control+k')
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Search pages and actions').fill('Evidence')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/evidence$/)
  })

  test('language toggle switches to Arabic right-to-left and back', async ({ page }) => {
    await page.goto('/dashboard')
    await page.getByRole('button', { name: /Language/ }).click()
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('لوحة المعلومات')
    await page.getByRole('button', { name: /اللغة/ }).click()
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  })

  test('theme toggle cycles light, dark and system', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/dashboard')
    const toggle = page.getByRole('button', { name: /^Theme:/ })
    await expect(toggle).toHaveAccessibleName('Theme: System')
    await toggle.click()
    await expect(page.locator('html')).not.toHaveClass(/dark/)
    await page.getByRole('button', { name: 'Theme: Light' }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
  })

  test('AI assistant answers cite evidence and open on the end side in RTL', async ({ page }) => {
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'AI Assistant' }).click()
    const drawer = page.getByRole('dialog')
    await drawer.getByRole('button', { name: 'Which evidence expires soon?' }).click()
    await expect(drawer.getByRole('link', { name: /EV-007/ })).toHaveAttribute('href', '/evidence?id=EV-007')
    await expect(drawer.getByText('AI output is a draft for human review.')).toBeVisible()
    const box = await drawer.boundingBox()
    expect(box && box.x + box.width).toBeGreaterThan(1400)
    expect(box?.width).toBeLessThanOrEqual(400)

    await useArabic(page)
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'المساعد الذكي' }).click()
    const rtlBox = await page.getByRole('dialog').boundingBox()
    expect(rtlBox?.x).toBeLessThan(5)
  })

  test('skip link moves focus to the main content', async ({ page }) => {
    await page.goto('/dashboard')
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#main-content')).toBeFocused()
  })
})
