'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest } from '@/lib/api/browser-client'
import type { ContributionLevel, MarksImportResult, ProgramDetail, ProgramSummary } from './types'

export type OutcomesLoadState = 'loading' | 'ready' | 'error'

/**
 * Programmes and the selected programme's outcomes, mapping and attainment (GET /v1/programs, /v1/programs/{id}).
 * Writes go to the API, which recalculates attainment and audits the change; the detail is then reloaded.
 */
export function useOutcomes() {
  const [programs, setPrograms] = useState<ProgramSummary[]>([])
  const [programId, setProgramId] = useState<string | null>(null)
  const [detail, setDetail] = useState<ProgramDetail | null>(null)
  const [state, setState] = useState<OutcomesLoadState>('loading')
  // Kept across retries without making reload depend on the selection.
  const selected = useRef<string | null>(null)

  const loadDetail = useCallback(async (id: string) => {
    setDetail(await apiRequest<ProgramDetail>(`/programs/${id}`))
  }, [])

  const reload = useCallback(async () => {
    setState('loading')
    try {
      const list = await apiRequest<ProgramSummary[]>('/programs')
      setPrograms(list)
      const id = list.find((program) => program.id === selected.current)?.id ?? list[0]?.id ?? null
      selected.current = id
      setProgramId(id)
      if (id) await loadDetail(id)
      else setDetail(null)
      setState('ready')
    } catch {
      setState('error')
    }
  }, [loadDetail])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  async function selectProgram(id: string) {
    selected.current = id
    setProgramId(id)
    setState('loading')
    try {
      await loadDetail(id)
      setState('ready')
    } catch {
      setState('error')
    }
  }

  async function setMapping(cloId: string, ploId: string, level: ContributionLevel) {
    await apiRequest(`/clos/${cloId}/plos/${ploId}`, { method: 'PUT', body: { level } })
    if (programId) await loadDetail(programId)
  }

  async function importMarks(courseId: string, csv: string): Promise<MarksImportResult> {
    const result = await apiRequest<MarksImportResult>(`/courses/${courseId}/marks`, { method: 'POST', body: { csv } })
    if (programId) await loadDetail(programId)
    return result
  }

  /** Phase 11: links a course to the account that teaches it (Review right, within the caller's scope). */
  async function setInstructor(courseId: string, userId: string | null) {
    await apiRequest(`/courses/${courseId}/instructor`, { method: 'PUT', body: { userId } })
    if (programId) await loadDetail(programId)
  }

  return { programs, programId, detail, state, reload, selectProgram, setMapping, importMarks, setInstructor }
}
