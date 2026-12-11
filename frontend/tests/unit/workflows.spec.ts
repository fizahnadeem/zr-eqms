import { expect, test } from '@playwright/test'
import { AUDIT_ACTIONS } from '@/features/admin/types'
import { dictionaries } from '@/lib/i18n/dictionaries'

const NEW_ACTIONS = ['kpiUpdated', 'kpiRetired', 'kpiRestored', 'courseFileReopened', 'outcomeEdited', 'termSaved', 'termDeleted'] as const

test.describe('workflow completions (phase 11, slice 5)', () => {
  test('the new audit actions are known and labelled in every language', () => {
    for (const action of NEW_ACTIONS) expect(AUDIT_ACTIONS).toContain(action)
    for (const dict of Object.values(dictionaries)) {
      for (const action of NEW_ACTIONS) expect(dict.admin.auditLog.actions[action], action).toBeTruthy()
    }
  })

  test('KPI, action owner, course file, outcome, term and criterion words exist in every language', () => {
    for (const dict of Object.values(dictionaries)) {
      expect(dict.kpis.form.editTitle).toContain('{code}')
      expect(dict.kpis.manage.retiredToast).toContain('{code}')
      expect(dict.kpis.manage.showRetired).toBeTruthy()
      expect(dict.audits.addAction.other).toBeTruthy()
      expect(dict.audits.addAction.reminderHint).toBeTruthy()
      expect(dict.courseFiles.detail.evidenceMissing).toContain('{code}')
      expect(dict.courseFiles.detail.reopenedBy).toContain('{note}')
      expect(dict.outcomes.edit.locked).toBeTruthy()
      expect(dict.outcomes.terms.saved).toContain('{name}')
      expect(dict.outcomes.tabs.terms).toBeTruthy()
      expect(dict.accreditation.live.newEvidence).toBeTruthy()
      expect(dict.accreditation.live.newEvidenceNotice).toBeTruthy()
    }
  })
})
