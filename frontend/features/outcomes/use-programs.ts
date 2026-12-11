'use client'

import { useEffect, useState } from 'react'
import type { ProgramSummary } from '@/features/outcomes/types'
import { apiRequest } from '@/lib/api/browser-client'

/**
 * The programmes the caller sees (GET /v1/programs, phase 11 role scoping), for pickers. Empty when the plan has
 * no outcomes or the request fails: the picker then offers only "university-wide".
 */
export function usePrograms(enabled = true): ProgramSummary[] {
  const [programs, setPrograms] = useState<ProgramSummary[]>([])
  useEffect(() => {
    if (!enabled) return
    let active = true
    apiRequest<ProgramSummary[]>('/programs')
      .then((list) => active && setPrograms(list))
      .catch(() => active && setPrograms([]))
    return () => {
      active = false
    }
  }, [enabled])
  return programs
}
