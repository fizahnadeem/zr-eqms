import { expect, seedStore, switchRole, test } from './fixtures'

test.describe('accreditation (ACC-1, ACC-2, ACC-3, ACC-4, AI-2, AI-3)', () => {
  test('frameworks show their imported standards version', async ({ page }) => {
    await page.goto('/accreditation')
    await expect(page.getByText(/Standards version 2023\.1, imported/)).toBeVisible()
    await page.getByRole('link', { name: 'Open framework: HEC PSG-2023' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'HEC PSG-2023' })).toBeVisible()
  })

  test('standards tree groups criteria and shows every verdict state with icon and label', async ({ page }) => {
    await page.goto('/accreditation/hec-psg-2023')
    const tree = page.getByRole('list', { name: 'Standards tree' })
    await expect(tree.getByRole('heading', { name: 'Governance' })).toBeVisible()
    for (const label of ['Met', 'Partly met', 'Missing']) {
      const badge = tree.getByText(label, { exact: true }).first()
      await expect(badge).toBeVisible()
      await expect(badge.locator('xpath=..').locator('svg')).toHaveCount(1)
    }
    await page.goto('/accreditation/ncaaa')
    await expect(page.getByText('Unclear', { exact: true }).first()).toBeVisible()
  })

  test('evidence is one click from a criterion', async ({ page }) => {
    await page.goto('/accreditation/hec-psg-2023')
    await page.getByRole('link', { name: 'EV-001' }).first().click()
    await expect(page).toHaveURL(/\/evidence\?id=EV-001/)
    await expect(page.getByRole('heading', { name: 'Strategic plan 2026-2030' })).toBeVisible()
  })

  test('a verified AI quote is highlighted in its source and labelled as a suggestion', async ({ page }) => {
    await page.goto('/accreditation/hec-psg-2023/HEC-1.1')
    await expect(page.getByText('AI suggestion', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('Quote verified in the source')).toBeVisible()
    await expect(page.locator('mark')).toHaveText(/Board of Governors approved/)
    await expect(page.getByText('Awaiting human review')).toBeVisible()
  })

  test('an unverifiable quote is downgraded to Unclear', async ({ page }) => {
    await page.goto('/accreditation/ncaaa/NCAAA-5.1')
    await expect(page.getByText(/quote was not found in the source/)).toBeVisible()
    await expect(page.locator('mark')).toHaveCount(0)
  })

  test('a reviewer accepts a verdict; readiness updates and the audit log records it', async ({ page }) => {
    await page.goto('/accreditation/hec-psg-2023/HEC-1.2')
    await page.getByRole('button', { name: 'Save decision' }).click()
    await expect(page.getByText(/Accepted by QA Director on/)).toBeVisible()

    await page.goto('/admin')
    await page.getByRole('tab', { name: 'Audit log' }).click()
    await expect(page.getByRole('row').filter({ hasText: 'Accepted AI verdict' }).filter({ hasText: 'HEC-1.2' })).toBeVisible()
  })

  test('changing or rejecting a verdict needs a note', async ({ page }) => {
    await page.goto('/accreditation/hec-psg-2023/HEC-2.1')
    await page.getByLabel('Change verdict').check()
    await page.getByLabel('Verdict to record').selectOption('met')
    await page.getByRole('button', { name: 'Save decision' }).click()
    await expect(page.locator('#verdict-note-error')).toHaveText('Explain why you changed or rejected the suggestion.')
    await page.getByLabel('Note').fill('Committee signed off both courses on 2 December.')
    await page.getByRole('button', { name: 'Save decision' }).click()
    await expect(page.getByText(/Changed by QA Director/)).toBeVisible()
    await page.goto('/accreditation/hec-psg-2023')
    const row = page.getByRole('listitem').filter({ hasText: 'HEC-2.1' })
    await expect(row.getByText('Met', { exact: true })).toBeVisible()
  })

  test('roles without review rights cannot decide (AI-3)', async ({ page }) => {
    await seedStore(page, { role: 'faculty' })
    await page.goto('/accreditation/hec-psg-2023/HEC-1.1')
    await expect(page.getByText('Your role can read this verdict but cannot review it.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save decision' })).toHaveCount(0)
  })

  test('self-study: edit, cite evidence, save and approve (ACC-3)', async ({ page }) => {
    await page.goto('/accreditation/hec-psg-2023')
    await page.getByRole('tab', { name: 'Self-study' }).click()
    await page.getByRole('button', { name: /HEC-4\.1/ }).click()
    await page.getByLabel('Narrative').fill('Annual review minutes are held in EV-002 and actions are tracked in EV-006.')
    await expect(page.getByRole('link', { name: 'EV-006' })).toBeVisible()
    await page.getByRole('button', { name: 'Save draft' }).click()
    await page.getByRole('button', { name: 'Approve section' }).click()
    await expect(page.getByRole('button', { name: /HEC-4\.1/ })).toContainText('Approved')
    await page.reload()
    await page.getByRole('tab', { name: 'Self-study' }).click()
    await page.getByRole('button', { name: /HEC-4\.1/ }).click()
    await expect(page.getByLabel('Narrative')).toHaveValue(/EV-006/)
  })

  test('faculty can draft but cannot approve; external reviewers cannot edit', async ({ page }) => {
    await page.goto('/accreditation/hec-psg-2023')
    await switchRole(page, 'faculty')
    await page.getByRole('tab', { name: 'Self-study' }).click()
    await expect(page.getByRole('button', { name: 'Approve section' })).toBeDisabled()
    await switchRole(page, 'externalReviewer')
    await expect(page.getByLabel('Narrative')).toHaveAttribute('readonly', '')
    await expect(page.getByRole('button', { name: 'Approve section' })).toHaveCount(0)
  })

  test('mock review questions refer to real weaknesses (ACC-4)', async ({ page }) => {
    await page.goto('/accreditation/hec-psg-2023')
    await page.getByRole('tab', { name: 'Mock review' }).click()
    await page.getByRole('button', { name: 'Run mock review' }).click()
    await expect(page.getByText('1 major, 3 minor, 0 observations')).toBeVisible()
    await expect(page.getByText('No evidence of overdue action tracking')).toBeVisible()
  })
})
