import { expect, test } from '@playwright/test'
import { accessEndProblem } from '@/features/admin/utils'
import { addDays, lastDayBefore, today } from '@/lib/clock'

test.describe('access expiry (phase 9)', () => {
  test('an end instant is the next midnight UTC after the last day', () => {
    expect(lastDayBefore('2026-12-04T00:00:00Z')).toBe('2026-12-03')
    expect(lastDayBefore('2026-12-04T00:00:00.000000+00:00')).toBe('2026-12-03')
  })

  test('reviewers need an end within 90 days; others may have none', () => {
    const now = today()
    expect(accessEndProblem('', 'faculty', false)).toBeNull()
    expect(accessEndProblem('', 'externalReviewer', true)).toBeNull() // the API applies 30 days
    expect(accessEndProblem('', 'externalReviewer', false)).toBe('required')
    expect(accessEndProblem(addDays(now, -1), 'faculty', false)).toBe('past')
    expect(accessEndProblem(now, 'externalReviewer', false)).toBeNull()
    expect(accessEndProblem(addDays(now, 90), 'externalReviewer', false)).toBeNull()
    expect(accessEndProblem(addDays(now, 91), 'externalReviewer', false)).toBe('range')
    expect(accessEndProblem(addDays(now, 400), 'qaDirector', false)).toBeNull()
  })
})
