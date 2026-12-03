import type { LiveCriterion, LiveVerdict } from './live-types'
import type { Criterion } from './types'
import type { CheckedSuggestion } from './utils'

/** Imported framework ids are UUIDs; sample framework ids are slugs such as "hec-psg-2023". */
export function isLiveId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
}

/** A live criterion in the shape the readiness score, mock reviewer and standards grouping already use. */
export function toCriterion(criterion: LiveCriterion): Criterion {
  return {
    id: criterion.code,
    standard: criterion.standard,
    title: criterion.title,
    status: criterion.status,
    weight: criterion.weight,
    evidenceIds: criterion.evidenceIds,
    gap: null,
  }
}

/**
 * A live verdict for the suggestion panel. The server has already checked the quote against the stored passage;
 * its result is used as is, so the panel shows exactly what was stored.
 */
export function toChecked(code: string, verdict: LiveVerdict): CheckedSuggestion {
  return {
    suggestion: {
      criterionId: code,
      suggested: verdict.suggestedStatus,
      evidenceId: verdict.evidenceId,
      page: verdict.page,
      quote: verdict.quote,
      sourceText: verdict.sourceText ?? '',
      rationale: verdict.rationale,
      confidence: verdict.confidence,
    },
    verified: verdict.verified,
    status: verdict.status,
  }
}
