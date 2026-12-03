import { expect, test } from '@playwright/test'
import type { LiveCriterion, LiveVerdict } from '@/features/accreditation/live-types'
import { isLiveId, toChecked, toCriterion } from '@/features/accreditation/live-utils'
import { readinessScore } from '@/features/accreditation/utils'

const live = (code: string, status: LiveCriterion['status'], weight = 1): LiveCriterion => ({
  id: crypto.randomUUID(),
  code,
  standard: 'Governance',
  title: code,
  weight,
  status,
  evidenceIds: [],
  awaitingReview: status === 'unclear',
  evaluating: false,
})

test.describe('live accreditation records (phase 5)', () => {
  test('imported framework ids are told apart from sample slugs', () => {
    expect(isLiveId('3f2b8c1e-9a4d-4f5e-8b7a-1c2d3e4f5a6b')).toBe(true)
    expect(isLiveId('hec-psg-2023')).toBe(false)
    expect(isLiveId('../3f2b8c1e-9a4d-4f5e-8b7a-1c2d3e4f5a6b')).toBe(false)
  })

  test('unreviewed criteria count as unclear in readiness (AI verdicts alone never count)', () => {
    const criteria = [live('A', 'met', 2), live('B', 'partial', 2), live('C', 'unclear', 4)].map(toCriterion)
    expect(readinessScore(criteria)).toBe(38)
    expect(criteria[0]).toMatchObject({ id: 'A', gap: null, evidenceIds: [] })
  })

  test('the server quote check is shown as stored, never recomputed', () => {
    const verdict: LiveVerdict = {
      id: 'v1',
      status: 'unclear',
      suggestedStatus: 'met',
      verified: false,
      quote: 'Every rubric is linked.',
      rationale: 'r',
      confidence: 0.6,
      evidenceId: 'EV-002',
      evidenceTitle: 'Rubrics',
      page: 4,
      sourceText: 'Links are complete for 11 of 15 outcomes.',
      passages: 6,
      provider: 'gemini',
      model: 'm',
      createdAt: '2026-12-03T10:00:00Z',
    }
    const checked = toChecked('NCAAA-5.1', verdict)
    expect(checked).toMatchObject({ verified: false, status: 'unclear' })
    expect(checked.suggestion).toMatchObject({ criterionId: 'NCAAA-5.1', suggested: 'met', evidenceId: 'EV-002', page: 4 })
  })
})
