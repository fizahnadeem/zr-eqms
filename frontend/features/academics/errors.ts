// Academics refusals the screens word specially (phase 11 QA). Anything else is the generic "failed" toast.
import { errorCode } from '@/lib/api/server-errors'

/**
 * Curriculum actions. `changed`: the version moved on in another tab or for another person (submitted, approved,
 * returned, or this step was decided already), so the page reloads. `own`: the approver prepared the version.
 */
export function curriculumActionError(failure: unknown): 'changed' | 'own' | null {
  const code = errorCode(failure)
  if (code === 'curriculum_not_draft' || code === 'curriculum_not_submitted' || code === 'already_decided') return 'changed'
  if (code === 'own_curriculum') return 'own'
  return null
}

/**
 * Question review and approval. `changed`: someone reviewed, approved or edited it first (409 question_not_draft on
 * review, question_not_reviewed on approve), so the list reloads. `own`: the author's own question.
 */
export function questionReviewError(failure: unknown): 'changed' | 'own' | null {
  const code = errorCode(failure)
  if (code === 'question_not_draft' || code === 'question_not_reviewed') return 'changed'
  if (code === 'own_question') return 'own'
  return null
}
