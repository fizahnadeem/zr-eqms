import { expect, test } from '@playwright/test'
import { newFilter, OPS, readyDefinition, startDefinition, type DatasetInfo } from '../../features/reports/types'
import { targetHref, templateProblems } from '../../features/governance/workflows'
import { dictionaries } from '@/lib/i18n/dictionaries'

const RISKS: DatasetInfo = {
  key: 'risks',
  available: true,
  columns: [
    { key: 'code', type: 'text', options: [] },
    { key: 'score', type: 'number', options: [] },
    { key: 'level', type: 'enum', options: ['low', 'medium', 'high', 'critical'] },
    { key: 'reviewOn', type: 'date', options: [] },
  ],
}

test.describe('report builder and workflow helpers (GOV-1, phase 11 slice 9)', () => {
  test('a new report starts with three columns and no filters', () => {
    expect(startDefinition(RISKS)).toEqual({ dataset: 'risks', columns: ['code', 'score', 'level'], filters: [], groupBy: null, sortBy: null, sortDesc: false })
  })

  test('filters default to their type’s first operator and drop out while empty', () => {
    expect(newFilter(RISKS.columns[2])).toEqual({ column: 'level', op: 'eq', value: 'low' })
    expect(newFilter(RISKS.columns[1])).toEqual({ column: 'score', op: 'min', value: '' })
    const definition = { ...startDefinition(RISKS), filters: [newFilter(RISKS.columns[1]), newFilter(RISKS.columns[2])] }
    expect(readyDefinition(definition).filters).toEqual([{ column: 'level', op: 'eq', value: 'low' }])
    expect(OPS.date).toEqual(['before', 'after'])
  })

  test('every column, operator and value has words in both languages', () => {
    for (const dict of Object.values(dictionaries)) {
      for (const key of ['code', 'score', 'level', 'reviewOn', 'awaitingReview', 'latestPeriod']) expect(dict.reports.columns).toHaveProperty(key)
      for (const value of [...RISKS.columns[2].options, 'true', 'false', 'actionPlanned']) expect(dict.reports.values).toHaveProperty(value)
    }
  })

  test('approval chains need a name and named steps; runs link to their record', () => {
    const steps = [{ name: 'QA check', role: 'qaDirector' as const }]
    expect(templateProblems({ name: ' ', targetType: 'evidence', steps, active: true })).toBe('name')
    expect(templateProblems({ name: 'Sign-off', targetType: 'evidence', steps: [{ name: '', role: 'dean' }], active: true })).toBe('steps')
    expect(templateProblems({ name: 'Sign-off', targetType: 'evidence', steps, active: true })).toBeNull()
    expect(targetHref('evidence', 'EV-004')).toBe('/evidence?id=EV-004')
    expect(targetHref('risk', 'R-001')).toBe('/audits?tab=risks')
    expect(targetHref('other', '')).toBeNull()
  })
})
