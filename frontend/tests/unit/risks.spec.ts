import { expect, test } from '@playwright/test'
import { AUDIT_ACTIONS } from '@/features/admin/types'
import { RISK_CATEGORIES, RISK_LEVELS, RISK_STATUSES, SCALE, heatmapCounts, riskLevel, type Risk } from '@/features/audits/risks'
import { dictionaries } from '@/lib/i18n/dictionaries'

const risk = (id: string, likelihood: number, impact: number, status: Risk['status'] = 'open'): Risk => ({
  id,
  code: id,
  title: id,
  description: '',
  category: 'academic',
  likelihood,
  impact,
  score: likelihood * impact,
  level: riskLevel(likelihood * impact),
  ownerName: 'QA Office',
  ownerId: null,
  mitigation: '',
  status,
  reviewOn: null,
  reviewDue: false,
  findings: [],
  createdBy: 'a',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
})

test.describe('risk register (RSK-1, phase 11, slice 7)', () => {
  test('levels follow the fixed bands of the API', () => {
    expect([1, 4, 5, 9, 10, 14, 15, 25].map(riskLevel)).toEqual(['low', 'low', 'medium', 'medium', 'high', 'high', 'critical', 'critical'])
    // Every cell of the 5 x 5 grid lands in exactly one band.
    const cells = SCALE.flatMap((l) => SCALE.map((i) => riskLevel(l * i)))
    expect(cells).toHaveLength(25)
    expect(new Set(cells)).toEqual(new Set(RISK_LEVELS))
  })

  test('the heatmap counts open risks per cell and leaves closed ones out', () => {
    const counts = heatmapCounts([risk('a', 5, 4), risk('b', 5, 4, 'mitigating'), risk('c', 2, 2, 'closed'), risk('d', 1, 3, 'accepted')])
    expect(Object.fromEntries(counts)).toEqual({ '5-4': 2, '1-3': 1 })
  })

  test('the risk words and audit actions exist in every language', () => {
    const actions = ['riskAdded', 'riskUpdated', 'riskFindingLinked', 'riskFindingUnlinked'] as const
    for (const action of actions) expect(AUDIT_ACTIONS).toContain(action)
    for (const dict of Object.values(dictionaries)) {
      const copy = dict.audits.risks
      expect(dict.audits.tabs.risks).toBeTruthy()
      for (const action of actions) expect(dict.admin.auditLog.actions[action], action).toBeTruthy()
      for (const level of RISK_LEVELS) expect(copy.level[level]).toBeTruthy()
      for (const status of RISK_STATUSES) expect(copy.status[status]).toBeTruthy()
      for (const category of RISK_CATEGORIES) expect(copy.category[category]).toBeTruthy()
      for (const value of SCALE) expect(copy.scale.likelihood[value] && copy.scale.impact[value]).toBeTruthy()
      for (const key of ['likelihood', 'impact', 'level', 'count']) expect(copy.cell).toContain(`{${key}}`)
      expect(copy.form.preview).toContain('{score}')
    }
  })
})
