import { expect, test } from '@playwright/test'
import {
  bloomCounts,
  higherOrderShare,
  validHours,
  weightTotal,
  workloadRatio,
  workloadState,
} from '../../features/academics/utils'

test.describe('academics helpers (ACD-1)', () => {
  test('the Bloom spread counts every level and the higher-order share', () => {
    const questions = [{ bloom: 'remember' }, { bloom: 'analyze' }, { bloom: 'create' }, { bloom: 'apply' }] as const
    expect(bloomCounts([...questions])).toEqual({ remember: 1, understand: 0, apply: 1, analyze: 1, evaluate: 0, create: 1 })
    expect(higherOrderShare([...questions])).toBe(0.5)
    expect(higherOrderShare([])).toBe(0)
  })

  test('rubric weights add up, ignoring what is not a number yet', () => {
    expect(weightTotal([{ weight: 60 }, { weight: 40 }])).toBe(100)
    expect(weightTotal([{ weight: 60 }, { weight: Number('') }, { weight: Number('x') }])).toBe(60)
  })

  test('teaching hours take one decimal, up to 80, like the API', () => {
    for (const ok of ['0', '12', '13.5', '80']) expect(validHours(ok)).toBe(true)
    for (const bad of ['', '-1', '12.25', '81', '1e2', 'abc']) expect(validHours(bad)).toBe(false)
  })

  test('workload is within, near or over the limit', () => {
    expect(workloadState(workloadRatio(10, 12))).toBe('ok')
    expect(workloadState(workloadRatio(11, 12))).toBe('near')
    expect(workloadState(workloadRatio(13, 12))).toBe('over')
    expect(workloadRatio(5, 0)).toBe(0)
  })
})
