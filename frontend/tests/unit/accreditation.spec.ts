import { expect, test } from '@playwright/test'
import { FRAMEWORKS } from '@/features/accreditation/data'
import { buildReviewFindings, countBySeverity } from '@/features/accreditation/review'
import type { Criterion, VerdictSuggestion } from '@/features/accreditation/types'
import { applyReviews, checkSuggestion, readinessScore, splitAroundQuote, verifyQuote } from '@/features/accreditation/utils'
import { VERDICT_SUGGESTIONS } from '@/features/accreditation/verdicts'

const criterion = (id: string, status: Criterion['status'], weight: number): Criterion => ({
  id,
  standard: 'S',
  title: id,
  status,
  weight,
  evidenceIds: [],
  gap: null,
})

test.describe('quote verification (AI-2, rule 3.5)', () => {
  test('accepts an exact quote, ignoring whitespace differences', () => {
    expect(verifyQuote('approved   the plan', 'The Board approved the plan in 2025.')).toBe(true)
    expect(verifyQuote('approved the plan', 'The Board approved\nthe plan.')).toBe(true)
  })

  test('rejects paraphrases, partial words and empty quotes', () => {
    expect(verifyQuote('approved a plan', 'The Board approved the plan.')).toBe(false)
    expect(verifyQuote('Approved the plan', 'The Board approved the plan.')).toBe(false)
    expect(verifyQuote('', 'anything')).toBe(false)
    expect(verifyQuote('   ', 'anything')).toBe(false)
  })

  test('an unverifiable quote turns the verdict into "unclear"', () => {
    const suggestion: VerdictSuggestion = {
      criterionId: 'X-1',
      suggested: 'met',
      evidenceId: 'EV-001',
      page: 1,
      quote: 'Every rubric is linked.',
      sourceText: 'Links are complete for 11 of 15 outcomes.',
      rationale: '',
      confidence: 0.6,
    }
    expect(checkSuggestion(suggestion)).toMatchObject({ verified: false, status: 'unclear' })
  })

  test('"missing" with no quote is allowed because it claims no evidence exists', () => {
    const suggestion = VERDICT_SUGGESTIONS.find((item) => item.criterionId === 'HEC-4.1')
    expect(suggestion && checkSuggestion(suggestion)).toMatchObject({ verified: true, status: 'missing' })
  })

  test('every sample suggestion except the deliberate paraphrase verifies', () => {
    const failing = VERDICT_SUGGESTIONS.filter((item) => !checkSuggestion(item).verified).map((item) => item.criterionId)
    expect(failing).toEqual(['NCAAA-5.1'])
  })

  test('splitAroundQuote returns the highlighted segment', () => {
    expect(splitAroundQuote('a b c', 'b')).toEqual(['a ', 'b', ' c'])
    expect(splitAroundQuote('a b c', 'z')).toBeNull()
  })
})

test.describe('readiness and reviews (ACC-2, AI-3)', () => {
  test('weights met as 1, partly met as 0.5, missing and unclear as 0', () => {
    const criteria = [criterion('a', 'met', 2), criterion('b', 'partial', 2), criterion('c', 'missing', 3), criterion('d', 'unclear', 1)]
    // (2*1 + 2*0.5) / 8 = 37.5 -> 38
    expect(readinessScore(criteria)).toBe(38)
    expect(readinessScore([])).toBe(0)
  })

  test('accepted and changed reviews override status; rejected reviews do not', () => {
    const criteria = [criterion('a', 'partial', 1), criterion('b', 'partial', 1), criterion('c', 'partial', 1)]
    const at = '2026-12-03T10:00:00Z'
    const result = applyReviews(criteria, {
      a: { criterionId: 'a', decision: 'accepted', finalStatus: 'met', note: '', reviewer: 'qaDirector', at },
      b: { criterionId: 'b', decision: 'changed', finalStatus: 'missing', note: 'x', reviewer: 'dean', at },
      c: { criterionId: 'c', decision: 'rejected', finalStatus: 'met', note: 'x', reviewer: 'dean', at },
    })
    expect(result.map((item) => item.status)).toEqual(['met', 'missing', 'partial'])
  })

  test('mock review findings come from actual weaknesses only (ACC-4)', () => {
    const hec = FRAMEWORKS[0]
    const findings = buildReviewFindings(hec.criteria)
    expect(findings.every((finding) => hec.criteria.find((item) => item.id === finding.criterionId)?.status !== 'met')).toBe(true)
    expect(countBySeverity(findings)).toEqual({ major: 1, minor: 3, observation: 0 })
  })

  test('HEC PSG-2023 and NCAAA are versioned (ACC-1)', () => {
    for (const framework of FRAMEWORKS) {
      expect(framework.version).toMatch(/\S/)
      expect(framework.importedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })
})
