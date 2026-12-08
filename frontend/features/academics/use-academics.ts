'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  BankQuestion,
  CurriculumVersion,
  EarlyWarnings,
  FacultyProfile,
  Rubric,
} from '@/features/academics/types'
import type { ProgramDetail, ProgramSummary } from '@/features/outcomes/types'
import { apiRequest } from '@/lib/api/browser-client'

export type AcademicsLoadState = 'loading' | 'ready' | 'error'

interface Access {
  /** External Reviewers do not see the question bank. */
  questions: boolean
  /** Early warnings need the Review right. */
  warnings: boolean
}

export interface ProgramData {
  detail: ProgramDetail
  curriculum: CurriculumVersion[]
  questions: BankQuestion[]
  rubrics: Rubric[]
  warnings: EarlyWarnings | null
}

/**
 * Academics for the selected programme (curriculum, questions, rubrics, early warnings) and the university's
 * faculty profiles. Writes go straight to the API (features/academics/components); `refresh` reloads after them.
 */
export function useAcademics(access: Access) {
  const [programs, setPrograms] = useState<ProgramSummary[]>([])
  const [programId, setProgramId] = useState<string | null>(null)
  const [data, setData] = useState<ProgramData | null>(null)
  const [faculty, setFaculty] = useState<FacultyProfile[]>([])
  const [me, setMe] = useState<FacultyProfile | null>(null)
  const [state, setState] = useState<AcademicsLoadState>('loading')
  const selected = useRef<string | null>(null)
  const { questions: canSeeQuestions, warnings: canSeeWarnings } = access

  const loadProgram = useCallback(
    async (id: string) => {
      const [detail, curriculum, questions, rubrics, warnings] = await Promise.all([
        apiRequest<ProgramDetail>(`/programs/${id}`),
        apiRequest<CurriculumVersion[]>(`/programs/${id}/curriculum`),
        canSeeQuestions ? apiRequest<BankQuestion[]>(`/programs/${id}/questions`) : Promise.resolve([]),
        apiRequest<Rubric[]>(`/programs/${id}/rubrics`),
        canSeeWarnings ? apiRequest<EarlyWarnings>(`/programs/${id}/early-warnings`) : Promise.resolve(null),
      ])
      setData({ detail, curriculum, questions, rubrics, warnings })
    },
    [canSeeQuestions, canSeeWarnings],
  )

  const loadFaculty = useCallback(async () => {
    const [list, mine] = await Promise.all([
      apiRequest<FacultyProfile[]>('/faculty'),
      apiRequest<FacultyProfile>('/faculty/me'),
    ])
    setFaculty(list)
    setMe(mine)
  }, [])

  const reload = useCallback(async () => {
    setState('loading')
    try {
      const [list] = await Promise.all([apiRequest<ProgramSummary[]>('/programs'), loadFaculty()])
      setPrograms(list)
      const id = list.find((program) => program.id === selected.current)?.id ?? list[0]?.id ?? null
      selected.current = id
      setProgramId(id)
      if (id) await loadProgram(id)
      else setData(null)
      setState('ready')
    } catch {
      setState('error')
    }
  }, [loadFaculty, loadProgram])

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
      await loadProgram(id)
      setState('ready')
    } catch {
      setState('error')
    }
  }

  /** After a write: reload the programme's lists (and the faculty, which the profile form changes). */
  async function refresh() {
    if (selected.current) await loadProgram(selected.current)
    await loadFaculty()
  }

  return { programs, programId, data, faculty, me, state, reload, selectProgram, refresh }
}
