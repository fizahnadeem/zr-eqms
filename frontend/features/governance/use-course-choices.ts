'use client'

import { useEffect, useState } from 'react'
import type { CourseFileSummary } from '@/features/course-files/types'
import { apiRequest } from '@/lib/api/browser-client'
import type { CourseChoice } from './workflows'

export interface CourseChoices {
  state: 'idle' | 'loading' | 'ready' | 'failed'
  offerings: CourseChoice[]
}

/**
 * Course offerings for the workflow start dialog, loaded once a course chain is chosen. The course-file list is
 * the one list of offerings with their term and programme. If it cannot be loaded (no outcomes plan, network),
 * the dialog still starts runs, and the API's 422 course_offering_required explains what is missing.
 */
export function useCourseChoices(enabled: boolean): CourseChoices {
  const [choices, setChoices] = useState<CourseChoices | null>(null)

  useEffect(() => {
    if (!enabled || choices !== null) return
    // Loading from the API is the effect's purpose; it runs once per dialog (choices is set at once).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChoices({ state: 'loading', offerings: [] })
    apiRequest<CourseFileSummary[]>('/course-files')
      .then((files) => setChoices({ state: 'ready', offerings: files.map(({ id, code, term, program }) => ({ id, code, term, program })) }))
      .catch(() => setChoices({ state: 'failed', offerings: [] }))
  }, [enabled, choices])

  return choices ?? { state: 'idle', offerings: [] }
}
