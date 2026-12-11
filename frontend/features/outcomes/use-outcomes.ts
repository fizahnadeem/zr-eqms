'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest } from '@/lib/api/browser-client'
import type { AcademicTerm, ContributionLevel, MarksImportResult, OutcomePatch, ProgramDetail, ProgramSummary } from './types'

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

  /** Phase 11: the server answers with the programme detail, so the tables update at once. */
  async function editOutcome(kind: 'peos' | 'plos' | 'clos', id: string, patch: OutcomePatch) {
    setDetail(await apiRequest<ProgramDetail>(`/${kind}/${id}`, { method: 'PATCH', body: patch }))
  }

  return { programs, programId, detail, state, reload, selectProgram, setMapping, importMarks, setInstructor, editOutcome }
}

/** Phase 11: term dates (GET /v1/terms); administrators set and remove them. */
export function useTerms() {
  const [terms, setTerms] = useState<AcademicTerm[]>([])
  const [state, setState] = useState<OutcomesLoadState>('loading')

  const reload = useCallback(async () => {
    try {
      setTerms(await apiRequest<AcademicTerm[]>('/terms'))
      setState('ready')
    } catch {
      setState('error')
    }
  }, [])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  async function save(name: string, startsOn: string, endsOn: string | null) {
    setTerms(await apiRequest<AcademicTerm[]>(`/terms/${encodeURIComponent(name)}`, { method: 'PUT', body: { startsOn, endsOn } }))
  }

  async function remove(name: string) {
    setTerms(await apiRequest<AcademicTerm[]>(`/terms/${encodeURIComponent(name)}`, { method: 'DELETE' }))
  }

  return { terms, state, reload, save, remove }
}
