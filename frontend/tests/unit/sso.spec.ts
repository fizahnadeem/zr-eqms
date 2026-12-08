import { expect, test } from '@playwright/test'
import { AUDIT_ACTIONS } from '@/features/admin/types'
import { SSO_REFUSAL_REASONS, refusalReason } from '@/features/sso/types'
import { dictionaries } from '@/lib/i18n/dictionaries'

test.describe('single sign-on (AUTH-3)', () => {
  test('the refusal page shows only its five public reasons', () => {
    for (const reason of SSO_REFUSAL_REASONS) expect(refusalReason(reason)).toBe(reason)
    for (const other of ['no_invitation', 'linked_elsewhere', 'domain', undefined, ['unverified'], '<script>']) {
      expect(refusalReason(other)).toBe('generic')
    }
  })

  test('every refusal reason and audit action has words in both languages', () => {
    for (const dict of Object.values(dictionaries)) {
      for (const reason of SSO_REFUSAL_REASONS) expect(dict.auth.refused[reason]).toBeTruthy()
      for (const action of AUDIT_ACTIONS) expect(dict.admin.auditLog.actions[action], action).toBeTruthy()
    }
    expect(AUDIT_ACTIONS).toHaveLength(115)
  })

  test('user-facing sign-in words name no identity provider', () => {
    for (const dict of Object.values(dictionaries)) {
      expect(JSON.stringify(dict.auth)).not.toMatch(/entra|google|microsoft/i)
      expect(JSON.stringify(dict.admin.sso)).not.toMatch(/entra|google|microsoft/i)
    }
  })
})
