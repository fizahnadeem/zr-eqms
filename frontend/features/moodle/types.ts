/** Moodle connector (phase 11, slice 10). Mirrors api/app/schemas/moodle.py. */

export type StudentField = 'idnumber' | 'username'
export type SkipReason = 'no_idnumber' | 'not_convention' | 'clo_unknown' | 'no_range' | 'not_percent'

export interface MoodleConnection {
  connected: boolean
  baseUrl: string
  studentField: StudentField
  siteName: string
  release: string
  missingFunctions: string[]
  checkedAt: string | null
  updatedBy: string
}

export interface SkippedItem {
  item: string
  reason: SkipReason
}

export interface SyncRun {
  id: string
  source: 'api' | 'nightly' | 'xml'
  status: 'ok' | 'failed'
  errorCode: string | null
  rows: number
  students: number
  withoutNumber: number
  skipped: SkippedItem[]
  requestedBy: string
  startedAt: string
}

export interface MoodleCourse {
  connected: boolean
  linked: boolean
  moodleCourseId: number | null
  shortName: string
  linkedBy: string
  runs: SyncRun[]
}

export interface MoodlePreview {
  rows: number
  students: number
  withoutNumber: number
  skipped: SkippedItem[]
  assessments: { assessment: string; clo: string; students: number }[]
}

/** Error codes the screens explain; anything else is the generic failure. */
export const MOODLE_ERRORS = [
  'moodle_token_invalid',
  'moodle_access_denied',
  'moodle_unreachable',
  'moodle_error',
  'moodle_url_invalid',
  'moodle_token_required',
  'moodle_not_connected',
  'moodle_course_not_found',
  'moodle_course_not_linked',
  'moodle_xml_invalid',
  'course_file_locked',
  'invalid_attendance',
  'no_rows',
  'no_marks',
  'encryption_key_missing',
  // Phase 11 QA (security review):
  'moodle_token_unreadable',
  'moodle_course_already_linked',
  'sync_in_progress',
] as const
export type MoodleErrorCode = (typeof MOODLE_ERRORS)[number]

export function moodleError(code: string | null | undefined): MoodleErrorCode | null {
  return MOODLE_ERRORS.includes(code as MoodleErrorCode) ? (code as MoodleErrorCode) : null
}
