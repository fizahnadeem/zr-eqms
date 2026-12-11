import { expect, test } from '@playwright/test'
import { AUDIT_ACTIONS } from '@/features/admin/types'
import { GOAL_STATUSES, goalProgress } from '@/features/governance/strategy'
import { dictionaries } from '@/lib/i18n/dictionaries'

test.describe('strategy (GOV-1, phase 11, slice 7)', () => {
  test('progress is the share of measured KPIs on target, and unknown until one is measured', () => {
    expect(goalProgress({ onTarget: 0, measured: 0 })).toBeNull()
    expect(goalProgress({ onTarget: 1, measured: 2 })).toBe(50)
    expect(goalProgress({ onTarget: 2, measured: 3 })).toBe(67)
    expect(goalProgress({ onTarget: 3, measured: 3 })).toBe(100)
  })

  test('the strategy words and audit actions exist in every language', () => {
    const actions = ['goalAdded', 'goalUpdated', 'goalKpiLinked', 'goalKpiUnlinked'] as const
    for (const action of actions) expect(AUDIT_ACTIONS).toContain(action)
    for (const dict of Object.values(dictionaries)) {
      const copy = dict.governance.strategy
      expect(dict.governance.tabs.strategy).toBeTruthy()
      for (const action of actions) expect(dict.admin.auditLog.actions[action], action).toBeTruthy()
      for (const status of GOAL_STATUSES) expect(copy.status[status]).toBeTruthy()
      for (const key of ['onTarget', 'measured']) expect(copy.progress).toContain(`{${key}}`)
      for (const key of ['value', 'period', 'target']) expect(copy.latest).toContain(`{${key}}`)
      expect(copy.form.editTitle).toContain('{code}')
    }
  })
})
