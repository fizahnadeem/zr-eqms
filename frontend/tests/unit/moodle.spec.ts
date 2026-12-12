import { expect, test } from '@playwright/test'
import { MOODLE_ERRORS, moodleError } from '../../features/moodle/types'
import { dictionaries } from '@/lib/i18n/dictionaries'

test.describe('Moodle connector helpers (phase 11, slice 10)', () => {
  test('known error codes are explained, others fall back to the generic failure', () => {
    expect(moodleError('moodle_token_invalid')).toBe('moodle_token_invalid')
    expect(moodleError('something_else')).toBeNull()
    expect(moodleError(null)).toBeNull()
  })

  test('every error code and skip reason has English and Arabic copy', () => {
    for (const dict of Object.values(dictionaries)) {
      for (const code of MOODLE_ERRORS) expect(dict.moodle.errors[code]).toBeTruthy()
      for (const reason of ['no_idnumber', 'not_convention', 'clo_unknown', 'no_range', 'not_percent'] as const) {
        expect(dict.moodle.course.reasons[reason]).toBeTruthy()
      }
      expect(dict.academics.warnings.flag.lowAttendance).toBeTruthy()
      expect(dict.academics.warnings.flag.inactive).toBeTruthy()
    }
  })
})
