'use client'

import { useCallback, useEffect, useState } from 'react'
import type { College } from '@/features/admin/types'
import type { ProgramSummary } from '@/features/outcomes/types'
import { usePlan } from '@/features/auth/use-plan'
import { apiRequest } from '@/lib/api/browser-client'

type LoadState = 'loading' | 'ready' | 'error'

/**
 * Colleges and programmes for role scoping (phase 11, AUTH-2), live only: GET /v1/colleges and GET /v1/programs.
 * Programmes need the outcomes plan feature; without it the list is empty and only colleges are managed.
 */
export function useColleges() {
  const [colleges, setColleges] = useState<College[]>([])
  const [programs, setPrograms] = useState<ProgramSummary[]>([])
  const [state, setState] = useState<LoadState>('loading')
  const hasOutcomes = usePlan().has('outcomes')

  const reload = useCallback(async () => {
    try {
      const [nextColleges, nextPrograms] = await Promise.all([
        apiRequest<College[]>('/colleges'),
        // Asked only when the plan has programmes, so a Basic university sees no refused request.
        hasOutcomes ? apiRequest<ProgramSummary[]>('/programs').catch(() => []) : Promise.resolve([]),
      ])
      setColleges(nextColleges)
      setPrograms(nextPrograms)
      setState('ready')
    } catch {
      setState('error')
    }
  }, [hasOutcomes])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  async function addCollege(code: string, name: string) {
    setColleges(await apiRequest<College[]>('/colleges', { method: 'POST', body: { code, name } }))
  }

  async function removeCollege(id: string) {
    await apiRequest(`/colleges/${id}`, { method: 'DELETE' })
    await reload()
  }

  async function moveProgram(programId: string, collegeId: string | null) {
    await apiRequest(`/programs/${programId}/college`, { method: 'PUT', body: { collegeId } })
    await reload()
  }

  return { colleges, programs, state, reload, addCollege, removeCollege, moveProgram }
}
