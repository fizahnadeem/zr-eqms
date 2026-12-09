import { expect, test } from '@playwright/test'
import { matchProgramId } from '@/features/evidence/utils'
import type { ProgramSummary } from '@/features/outcomes/types'
import { dictionaries } from '@/lib/i18n/dictionaries'

const PROGRAMS: ProgramSummary[] = [
  { id: 'p1', code: 'BSCS', name: 'BS Computer Science', courseCount: 2 },
  { id: 'p2', code: 'BSSE', name: 'BS Software Engineering', courseCount: 3 },
]

test.describe('role scoping (phase 11, AUTH-2)', () => {
  test('evidence is filed under a programme only on an exact code or name match', () => {
    expect(matchProgramId('bscs', PROGRAMS)).toBe('p1')
    expect(matchProgramId(' BS Software Engineering ', PROGRAMS)).toBe('p2')
    expect(matchProgramId('BS', PROGRAMS)).toBeNull() // no partial matches
    expect(matchProgramId('', PROGRAMS)).toBeNull()
    expect(matchProgramId('BSCS', [])).toBeNull() // no programmes seen: university-wide
  })

  test('the scoping screens are worded in every language', () => {
    for (const dict of Object.values(dictionaries)) {
      expect(dict.admin.tabs.colleges).toBeTruthy()
      expect(dict.admin.colleges.add).toBeTruthy()
      expect(dict.admin.scope.title).toContain('{name}')
      expect(dict.outcomes.instructors.choose).toContain('{course}')
      expect(dict.audits.auditList.wholeUniversity).toBeTruthy()
    }
  })
})

test.describe('privacy settings (phase 11, slice 2)', () => {
  test('choices for emails that do not exist yet are marked, in every language', async () => {
    const { NOT_SENT_YET } = await import('@/features/settings/options')
    expect([...NOT_SENT_YET].sort()).toEqual(['earlyWarnings', 'weeklyDigest'])
    for (const dict of Object.values(dictionaries)) {
      expect(dict.settings.notifications.notSentYet).toBeTruthy()
      expect(dict.settings.privacy.export.button).toBeTruthy()
      expect(dict.admin.auditLog.actions.personalDataExported).toBeTruthy()
    }
  })
})
