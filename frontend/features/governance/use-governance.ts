'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Committee, Decision, Meeting, Person, Policy, TransparencySettings } from '@/features/governance/types'
import { apiRequest } from '@/lib/api/browser-client'

export type GovernanceLoadState = 'loading' | 'ready' | 'error'

export interface GovernanceData {
  committees: Committee[]
  meetings: Meeting[]
  policies: Policy[]
  decisions: Decision[]
  transparency: TransparencySettings
  /** Accounts to link as members and owners; only loaded for the Edit right. */
  people: Person[]
}

/**
 * The university's governance records (GOV-1). Writes go straight to the API (features/governance/components);
 * `refresh` reloads after them.
 */
export function useGovernance(canEdit: boolean) {
  const [data, setData] = useState<GovernanceData | null>(null)
  const [state, setState] = useState<GovernanceLoadState>('loading')

  const load = useCallback(async () => {
    const [committees, meetings, policies, decisions, transparency, people] = await Promise.all([
      apiRequest<Committee[]>('/governance/committees'),
      apiRequest<Meeting[]>('/governance/meetings'),
      apiRequest<Policy[]>('/governance/policies'),
      apiRequest<Decision[]>('/governance/decisions'),
      apiRequest<TransparencySettings>('/governance/transparency'),
      canEdit ? apiRequest<Person[]>('/governance/people') : Promise.resolve([]),
    ])
    setData({ committees, meetings, policies, decisions, transparency, people })
  }, [canEdit])

  const reload = useCallback(async () => {
    setState('loading')
    try {
      await load()
      setState('ready')
    } catch {
      setState('error')
    }
  }, [load])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  return { data, state, reload, refresh: load }
}
