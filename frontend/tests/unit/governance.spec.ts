import { expect, test } from '@playwright/test'
import { canPublishPolicy, policyStateTone, reviewCounts, transparencyPath, validEvidenceCode } from '../../features/governance/utils'
import { contractTone, dueDiligenceTone, vendorSummary } from '../../features/vendors/utils'
import { GOVERNANCE_FEATURE, PLAN_LIMITS } from '../../lib/constants'

test.describe('governance and vendors helpers (GOV-1)', () => {
  test('governance follows one plan feature, and the plans that include it', () => {
    expect(GOVERNANCE_FEATURE).toBe('quality')
    expect(PLAN_LIMITS.basic.features).not.toContain(GOVERNANCE_FEATURE)
    expect(PLAN_LIMITS.pro.features).toContain(GOVERNANCE_FEATURE)
  })

  test('evidence codes are optional but must look like the API expects', () => {
    for (const ok of ['', '  ', 'EV-001', 'EV-123456']) expect(validEvidenceCode(ok)).toBe(true)
    for (const bad of ['EV-1', 'ev-001', 'EV-0000001', 'DOC-001']) expect(validEvidenceCode(bad)).toBe(false)
  })

  test('only an approved, unpublished policy can be published', () => {
    const version = { id: 'v', version: '1', summary: '', evidenceCode: null, reviewDue: '2027-01-01', status: 'approved' as const, draftedBy: 'x', createdAt: '', approvedBy: 'y', approvedAt: '' }
    expect(canPublishPolicy({ current: null, published: false })).toBe(false)
    expect(canPublishPolicy({ current: version, published: false })).toBe(true)
    expect(canPublishPolicy({ current: version, published: true })).toBe(false)
  })

  test('review states count and colour as the API computed them', () => {
    expect(reviewCounts([{ reviewState: 'overdue' }, { reviewState: 'reviewDue' }, { reviewState: 'reviewDue' }, { reviewState: 'draft' }])).toEqual({
      draft: 1,
      current: 0,
      reviewDue: 2,
      overdue: 1,
    })
    expect(policyStateTone('overdue')).toBe('danger')
    expect(policyStateTone('draft')).toBe('neutral')
  })

  test('vendor summary and tones come from the computed states', () => {
    const vendors = [
      { reviewOverdue: true, dueDiligence: 'expired' as const, contractState: 'ending' as const },
      { reviewOverdue: false, dueDiligence: 'complete' as const, contractState: 'none' as const },
    ]
    expect(vendorSummary(vendors)).toEqual({ total: 2, overdueReview: 1, expiredDiligence: 1, contractsEnding: 1 })
    expect(dueDiligenceTone('expired')).toBe('danger')
    expect(contractTone('ending')).toBe('warning')
  })

  test('the public page lives under the university slug', () => {
    expect(transparencyPath('demo-university')).toBe('/transparency/demo-university')
  })
})
