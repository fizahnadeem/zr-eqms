'use client'

import { useMemo } from 'react'
import { useEqmsStore } from '@/lib/store/eqms-store'
import type { Criterion } from './types'
import { applyReviews } from './utils'

/** Criteria with accepted or changed human reviews applied. */
export function useEffectiveCriteria(criteria: Criterion[]): Criterion[] {
  const reviews = useEqmsStore((state) => state.reviews)
  return useMemo(() => applyReviews(criteria, reviews), [criteria, reviews])
}
