import type { Criterion, CriterionReview, CriterionStatus, VerdictSuggestion } from './types'

// Partly met criteria earn half credit so progress reflects work in flight.
const CREDIT: Record<CriterionStatus, number> = {
  met: 1,
  partial: 0.5,
  missing: 0,
  unclear: 0,
}

export function readinessScore(criteria: Criterion[]): number {
  const totalWeight = criteria.reduce((sum, criterion) => sum + criterion.weight, 0)
  if (totalWeight === 0) return 0
  const earned = criteria.reduce((sum, criterion) => sum + criterion.weight * CREDIT[criterion.status], 0)
  return Math.round((earned / totalWeight) * 100)
}

export function groupByStandard(criteria: Criterion[]): Map<string, Criterion[]> {
  const groups = new Map<string, Criterion[]>()
  for (const criterion of criteria) {
    groups.set(criterion.standard, [...(groups.get(criterion.standard) ?? []), criterion])
  }
  return groups
}

const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u0640]/g
const WORD_CHAR = /[\p{L}\p{N}\p{M}_]/u

// Same normalisation as the worker's verify.normalise (NFKC, invisible characters, spaces).
function normalise(text: string): string {
  return text.normalize('NFKC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
}

/** True when needle occurs in haystack starting and ending on word boundaries (no mid-word cuts). */
function containsWholeWords(haystack: string, needle: string): boolean {
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    const end = at + needle.length
    const cutBefore = at > 0 && WORD_CHAR.test(needle[0]) && WORD_CHAR.test(haystack[at - 1])
    const cutAfter =
      end < haystack.length && WORD_CHAR.test(needle[needle.length - 1]) && WORD_CHAR.test(haystack[end])
    if (!cutBefore && !cutAfter) return true
  }
  return false
}

/** A quote is verified only if it appears word for word, as whole words, in the source text (rule 3.5). */
export function verifyQuote(quote: string, sourceText: string): boolean {
  const needle = normalise(quote)
  return needle.length > 0 && containsWholeWords(normalise(sourceText), needle)
}

export interface CheckedSuggestion {
  suggestion: VerdictSuggestion
  verified: boolean
  /** The verdict after the quote check: unverifiable quotes become "unclear". */
  status: CriterionStatus
}

export function checkSuggestion(suggestion: VerdictSuggestion): CheckedSuggestion {
  // "Missing" needs no supporting quote: it states that no evidence was found.
  if (suggestion.suggested === 'missing' && suggestion.quote === '') {
    return { suggestion, verified: true, status: 'missing' }
  }
  const verified = verifyQuote(suggestion.quote, suggestion.sourceText)
  return { suggestion, verified, status: verified ? suggestion.suggested : 'unclear' }
}

/** Applies accepted and changed human reviews on top of the stored criterion status. */
export function applyReviews(criteria: Criterion[], reviews: Record<string, CriterionReview>): Criterion[] {
  return criteria.map((criterion) => {
    const review = reviews[criterion.id]
    if (!review || review.decision === 'rejected') return criterion
    return { ...criterion, status: review.finalStatus }
  })
}

/** Splits text around the first verified occurrence of a quote so the UI can highlight it. */
export function splitAroundQuote(sourceText: string, quote: string): [string, string, string] | null {
  const index = quote ? sourceText.indexOf(quote) : -1
  if (index < 0) return null
  return [sourceText.slice(0, index), quote, sourceText.slice(index + quote.length)]
}
