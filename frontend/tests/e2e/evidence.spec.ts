import { expect, seedStore, test } from './fixtures'

const pdf = { name: 'quality-policy.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 sample') }

test.describe('evidence library (EVD-1, EVD-2, AI-3)', () => {
  test('lists documents with processing, expiry and pending tag states', async ({ page }) => {
    await page.goto('/evidence')
    await expect(page.getByText('10 documents')).toBeVisible()
    const table = page.getByRole('table', { name: 'Evidence documents' })
    await expect(table.getByRole('row').filter({ hasText: 'EV-003' }).getByText('Expired')).toBeVisible()
    await expect(table.getByRole('row').filter({ hasText: 'EV-007' }).getByText('Expires soon')).toBeVisible()
    await expect(table.getByText('Ready').first()).toBeVisible()
  })

  test('shows Arabic OCR documents with their language', async ({ page }) => {
    await page.goto('/evidence?id=EV-010')
    await expect(page.getByText('Arabic', { exact: true })).toBeVisible()
    await expect(page.getByText('Text extracted with OCR from a scan')).toBeVisible()
  })

  test('upload runs processing then offers AI tag suggestions to accept', async ({ page }) => {
    await page.goto('/evidence')
    await page.getByRole('button', { name: 'Upload evidence' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('File').setInputFiles(pdf)
    await dialog.getByLabel('Document title').fill('Quality assurance policy')
    await dialog.getByLabel('Owner').fill('Dana Rahman')
    await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()

    const detail = page.getByLabel('Quality assurance policy')
    await expect(detail.getByText('Extracting text')).toBeVisible()
    await expect(detail.getByText('Ready')).toBeVisible({ timeout: 5000 })
    await detail.getByRole('button', { name: 'Accept: HEC-1.1' }).click()
    await expect(detail.getByText('Tag accepted')).toBeVisible()
    await expect(page.getByText('11 documents')).toBeVisible()
  })

  test('accepts scanned images and rejects other file types and empty fields', async ({ page }) => {
    await page.goto('/evidence')
    await page.getByRole('button', { name: 'Upload evidence' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()
    await expect(dialog.getByText('Choose a file to upload.')).toBeVisible()
    await expect(dialog.getByText('Enter a document title.')).toBeVisible()
    await dialog.getByLabel('File').setInputFiles({ name: 'run.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('x') })
    await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()
    await expect(dialog.getByText(/Choose a PDF, DOCX, XLSX or scanned image/)).toBeVisible()
    await dialog.getByLabel('File').setInputFiles({ name: 'minutes-scan.png', mimeType: 'image/png', buffer: Buffer.from('png') })
    await dialog.getByLabel('Document title').fill('Scanned minutes')
    await dialog.getByLabel('Owner').fill('Dean office')
    await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()
    await expect(page.getByLabel('Scanned minutes').getByText('Text extracted with OCR from a scan')).toBeVisible()
  })

  test('a new version keeps the history (EVD-2)', async ({ page }) => {
    await page.goto('/evidence?id=EV-002')
    await page.getByRole('button', { name: 'Upload new version' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('File').setInputFiles({ ...pdf, name: 'council-minutes-q2-2026-v2.pdf' })
    await dialog.getByRole('button', { name: 'Upload version' }).click()
    const detail = page.getByLabel('Council minutes, Q2 2026')
    await expect(detail.getByText('Version 2')).toBeVisible()
    await expect(detail.getByText('Version 1')).toBeVisible()
  })

  test('filters narrow the list and can be cleared', async ({ page }) => {
    await page.goto('/evidence')
    await page.getByLabel('Expiry').selectOption('expired')
    await expect(page.getByText('2 documents')).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(page.getByText('10 documents')).toBeVisible()
    await page.getByLabel('Search').fill('no-such-document')
    await expect(page.getByText(/No evidence matches these filters/)).toBeVisible()
  })

  test('delete asks for confirmation and is audited', async ({ page }) => {
    await page.goto('/evidence?id=EV-005')
    const detail = page.getByLabel('ABET direct measures summary')
    await detail.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText(/Delete this evidence record\?/)).toBeVisible()
    await page.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.getByText('9 documents')).toBeVisible()
    await page.goto('/admin')
    await page.getByRole('tab', { name: 'Audit log' }).click()
    await expect(page.getByRole('row').filter({ hasText: 'Deleted evidence' }).filter({ hasText: 'EV-005' })).toBeVisible()
  })

  test('external reviewers can read but not change evidence', async ({ page }) => {
    await seedStore(page, { role: 'externalReviewer' })
    await page.goto('/evidence?id=EV-001')
    await expect(page.getByText('Your role can view this module but cannot change it.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Upload evidence' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Accept/ })).toHaveCount(0)
  })
})
