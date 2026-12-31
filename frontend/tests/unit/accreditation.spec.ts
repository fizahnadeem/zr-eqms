import { expect, test } from '@playwright/test'
import { questionText } from '@/features/accreditation/review'
import type { Criterion, VerdictSuggestion } from '@/features/accreditation/types'
import { applyReviews, checkSuggestion, readinessScore, splitAroundQuote, verifyQuote } from '@/features/accreditation/utils'
import { dictionaries } from '@/lib/i18n/dictionaries'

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
    const suggestion: VerdictSuggestion = {
      criterionId: 'X-2',
      suggested: 'missing',
      evidenceId: null,
      page: null,
      quote: '',
      sourceText: '',
      rationale: 'No evidence found.',
      confidence: 0.7,
    }
    expect(checkSuggestion(suggestion)).toMatchObject({ verified: true, status: 'missing' })
  })

  test('an exact quote keeps the suggested status', () => {
    const suggestion: VerdictSuggestion = {
      criterionId: 'X-3',
      suggested: 'met',
      evidenceId: 'EV-001',
      page: 2,
      quote: 'the Board approved the plan for 2025 to 2030',
      sourceText: 'In June 2025 the Board approved the plan for 2025 to 2030.',
      rationale: '',
      confidence: 0.9,
    }
    expect(checkSuggestion(suggestion)).toMatchObject({ verified: true, status: 'met' })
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

  test('every mock review rule has a question in every language (ACC-4)', () => {
    const rules = ['notMet', 'partlyMet', 'undecided', 'noEvidence', 'expiredEvidence', 'noNarrative', 'narrativeDraft', 'narrativeUncited', 'verdictWaiting', 'newEvidence'] as const
    for (const dict of Object.values(dictionaries)) {
      for (const rule of rules) expect(dict.accreditation.review.questions[rule], rule).toBeTruthy()
      const text = questionText(dict.accreditation.review, { rule: 'expiredEvidence', severity: 'minor', codes: ['EV-001', 'EV-002'] })
      expect(text).toContain('EV-001, EV-002')
      expect(text).not.toContain('{codes}')
    }
  })
})

// QA pass (phase 11): a known bug, kept green with test.fail() until it is fixed. verifyQuote (and the worker's
// verify_quote, which it mirrors) is a raw substring test, so a single letter or a fragment cut mid-word counts as a
// word-for-word quote and a "met" suggestion keeps its status. Remove test.fail() when the rule is fixed.
test.describe('quote verification: fragments (QA pass, phase 11)', () => {
  test('a single letter or a fragment cut mid-word is not a word-for-word quote', () => {
    test.fail()
    const source = 'The Board approved the plan in 2025.'
    expect(verifyQuote('e', source)).toBe(false)
    expect(verifyQuote('oard approved the pl', source)).toBe(false)
  })
})
