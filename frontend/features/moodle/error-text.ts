// The words for a refused Moodle action or a failed sync run (phase 11 QA).
import { moodleError } from '@/features/moodle/types'
import { ApiError } from '@/lib/api/browser-client'
import type { Dictionary } from '@/lib/i18n/en'

/**
 * `linking`: the course-link call, where 403 means the role may not link (Faculty). A failed run's errorCode
 * (course_file_locked, no_marks, moodle_unreachable ...) reads the same as the matching API error.
 */
export function moodleErrorText(failure: unknown, dict: Dictionary, linking = false): string {
  if (linking && failure instanceof ApiError && failure.status === 403) return dict.moodle.course.linkForbidden
  const code = moodleError(failure instanceof ApiError ? failure.code : null)
  return code ? dict.moodle.errors[code] : dict.moodle.failed
}

/**
 * A run's errorCode in words; an unknown code is shown as the generic failure, never as the raw code. A run failed
 * with moodle_course_not_linked met an unlink or a disconnect during its fetch (it wrote nothing), so it gets its
 * own words rather than the API error's "link this course first".
 */
export function runErrorText(errorCode: string | null, dict: Dictionary): string {
  if (errorCode === 'moodle_course_not_linked') return dict.moodle.runErrors.moodle_course_not_linked
  const code = moodleError(errorCode)
  return code ? dict.moodle.errors[code] : dict.moodle.failed
}
