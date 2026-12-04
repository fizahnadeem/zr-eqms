import { PDF, daysFromToday, expect, seedStore, test, uploadEvidence } from './fixtures'

test.describe('evidence library (EVD-1, EVD-2, AI-3)', () => {
  test('starts empty: no sample documents ship', async ({ page }) => {
    await page.goto('/evidence')
    await expect(page.getByText('0 documents')).toBeVisible()
    await expect(page.getByText('No evidence yet. Upload a document to get started.')).toBeVisible()
    await expect(page.getByText(/No evidence matches these filters/)).toHaveCount(0)
  })

  test('upload runs processing; demo mode makes no AI suggestions', async ({ page }) => {
    await page.goto('/evidence')
    await page.getByRole('button', { name: 'Upload evidence' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('File').setInputFiles(PDF)
    await dialog.getByLabel('Document title').fill('Quality assurance policy')
    await dialog.getByLabel('Program').fill('BS Computer Science')
    await dialog.getByLabel('Owner').fill('QA Office')
    await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()

    const detail = page.getByLabel('Quality assurance policy')
    await expect(detail.getByText('Extracting text')).toBeVisible()
    await expect(detail.getByText('Ready')).toBeVisible({ timeout: 5000 })
    await expect(detail.getByRole('button', { name: /^Accept/ })).toHaveCount(0)
    await expect(page.getByText('1 documents')).toBeVisible()
  })

  test('lists documents with expiry states', async ({ page }) => {
    await uploadEvidence(page, { title: 'Lab safety certificate', expiresOn: daysFromToday(-3) })
    await uploadEvidence(page, { title: 'Advising records', expiresOn: daysFromToday(17) })
    const table = page.getByRole('table', { name: 'Evidence documents' })
    await expect(table.getByRole('row').filter({ hasText: 'Lab safety certificate' }).getByText('Expired')).toBeVisible()
    await expect(table.getByRole('row').filter({ hasText: 'Advising records' }).getByText('Expires soon')).toBeVisible()
  })

  test('accepts scanned images and rejects other file types and empty fields', async ({ page }) => {
    await page.goto('/evidence')
    await page.getByRole('button', { name: 'Upload evidence' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()
    await expect(dialog.getByText('Choose a file to upload.')).toBeVisible()
    await expect(dialog.getByText('Enter a document title.')).toBeVisible()
    await expect(dialog.getByText('Enter the program.')).toBeVisible()
    await dialog.getByLabel('File').setInputFiles({ name: 'run.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('x') })
    await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()
    await expect(dialog.getByText(/Choose a PDF, DOCX, XLSX or scanned image/)).toBeVisible()
    await dialog.getByLabel('File').setInputFiles({ name: 'minutes-scan.png', mimeType: 'image/png', buffer: Buffer.from('png') })
    await dialog.getByLabel('Document title').fill('Scanned minutes')
    await dialog.getByLabel('Program').fill('BS Computer Science')
    await dialog.getByLabel('Owner').fill('Dean office')
    await dialog.getByRole('button', { name: 'Upload and suggest tags' }).click()
    await expect(page.getByLabel('Scanned minutes').getByText('Text extracted with OCR from a scan')).toBeVisible()
  })

  test('a new version keeps the history (EVD-2)', async ({ page }) => {
    await uploadEvidence(page, { title: 'Council minutes' })
    await page.getByRole('button', { name: 'Upload new version' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('File').setInputFiles({ ...PDF, name: 'council-minutes-v2.pdf' })
    await dialog.getByRole('button', { name: 'Upload version' }).click()
    const detail = page.getByLabel('Council minutes')
    await expect(detail.getByText('Version 2')).toBeVisible()
    await expect(detail.getByText('Version 1')).toBeVisible()
  })

  test('filters narrow the list and can be cleared', async ({ page }) => {
    await uploadEvidence(page, { title: 'Expired certificate', expiresOn: daysFromToday(-3) })
    await uploadEvidence(page, { title: 'Current policy' })
    await page.getByLabel('Expiry').selectOption('expired')
    await expect(page.getByText('1 documents')).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(page.getByText('2 documents')).toBeVisible()
    await page.getByLabel('Search').fill('no-such-document')
    await expect(page.getByText(/No evidence matches these filters/)).toBeVisible()
  })

  test('delete asks for confirmation and is audited', async ({ page }) => {
    await uploadEvidence(page, { title: 'Measures summary' })
    const detail = page.getByLabel('Measures summary')
    await detail.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText(/Delete this evidence record\?/)).toBeVisible()
    await page.getByRole('button', { name: 'Confirm delete' }).click()
    await expect(page.getByText('0 documents')).toBeVisible()
    await page.goto('/admin')
    await page.getByRole('tab', { name: 'Audit log' }).click()
    await expect(page.getByRole('row').filter({ hasText: 'Deleted evidence' }).filter({ hasText: 'EV-001' })).toBeVisible()
  })

  test('external reviewers can read but not change evidence', async ({ page }) => {
    await seedStore(page, { role: 'externalReviewer' })
    await page.goto('/evidence')
    await expect(page.getByText('Your role can view this module but cannot change it.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Upload evidence' })).toHaveCount(0)
  })
})
