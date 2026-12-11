import type { ReviewQuestion } from './types'
import type { Dictionary } from '@/lib/i18n/en'

/** Mock reviewer (ACC-4): the reader's words for one rule-based question; the API sends rule codes only. */
export function questionText(copy: Dictionary['accreditation']['review'], question: ReviewQuestion): string {
  return copy.questions[question.rule].replace('{codes}', question.codes.join(', '))
}
