'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from '@/features/auth/session-context'
import { apiRequest } from '@/lib/api/browser-client'
import type { LiveCriterion } from './live-types'

/** A framework version active for the university (GET /v1/frameworks, ACC-1; activated by the Super Admin, REG-1). */
export interface ImportedFramework {
  id: string
  code: string
  name: string
  body: string
  version: string
  importedOn: string
  criteriaCount: number
  /** Each with its live status (phase 5). */
  criteria: LiveCriterion[]
}

/** Imported frameworks when signed in; an empty list in demo mode, where sample frameworks are used instead. */
export function useImportedFrameworks() {
  const live = useSession() !== null
  const [frameworks, setFrameworks] = useState<ImportedFramework[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(live ? 'loading' : 'ready')

  const reload = useCallback(async () => {
    if (!live) return
    setState('loading')
    try {
      setFrameworks(await apiRequest<ImportedFramework[]>('/frameworks'))
      setState('ready')
    } catch {
      setState('error')
    }
  }, [live])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  return { live, frameworks, state, reload }
}
