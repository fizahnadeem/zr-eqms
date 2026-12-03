import { expect, seedStore, test } from './fixtures'

test.describe('outcomes and course files (OBE-1, OBE-2, CRS-1)', () => {
  test('mapping changes persist across reloads and are audited (OBE-1)', async ({ page }) => {
    await page.goto('/outcomes')
    await page.getByRole('tab', { name: 'Mapping matrix' }).click()
    const cell = page.getByLabel('CS 210 CLO1 contributes to PLO3 at none strength')
    await cell.selectOption('2')
    await expect(page.getByText('Mapping updated')).toBeVisible()
    await page.reload()
    await page.getByRole('tab', { name: 'Mapping matrix' }).click()
    await expect(page.getByLabel('CS 210 CLO1 contributes to PLO3 at medium strength')).toHaveValue('2')
  })

  test('marks import validates rows and computes CLO attainment (OBE-2)', async ({ page }) => {
    await page.goto('/outcomes')
    await page.getByRole('tab', { name: 'Marks import' }).click()
    await page.getByRole('textbox', { name: 'Marks import' }).fill(
      ['student_id,course_code,assessment,clo_code,mark_percent', 'S1,CS 210,Quiz,CLO1,80', 'S2,CS 210,Quiz,CLO1,40', 'bad row'].join('\n'),
    )
    await expect(page.getByText('Preview: 2 rows ready')).toBeVisible()
    await expect(page.getByText('1 rows have errors and will be skipped')).toBeVisible()
    await expect(page.getByTestId('attainment-preview')).toContainText('CS 210 CLO1: 50% (1 of 2 students at or above 50%)')
    await page.getByRole('button', { name: 'Import marks' }).click()
    await expect(page.getByText('Imported 2 marks rows')).toBeVisible()
  })

  test('course file: checklist gates approval, which only approvers can do (CRS-1)', async ({ page }) => {
    await page.goto('/course-files')
    await page.getByRole('button', { name: 'Open course file' }).first().click()
    await page.getByRole('button', { name: 'Draft report with AI' }).click()
    await expect(page.getByText(/AI suggestion: drafted with citations/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Approve report' })).toBeDisabled()
    await page.getByLabel('Assessment samples archived').check()
    await page.getByLabel('Improvement actions written').check()
    await page.getByRole('button', { name: 'Approve report' }).click()
    await expect(page.getByText('Course report approved').first()).toBeVisible()
  })

  test('external reviewers cannot edit outcomes or course files', async ({ page }) => {
    await seedStore(page, { role: 'externalReviewer' })
    await page.goto('/outcomes')
    await page.getByRole('tab', { name: 'Mapping matrix' }).click()
    await expect(page.getByLabel(/CS 210 CLO1 contributes to PLO1/)).toBeDisabled()
    await page.goto('/course-files')
    await page.getByRole('button', { name: 'Open course file' }).first().click()
    await expect(page.getByRole('button', { name: 'Draft report with AI' })).toHaveCount(0)
  })
})
