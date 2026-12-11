'use client'

import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '@/lib/api/browser-client'
import type { Kpi, KpiInput, KpiPatch, KpiValueInput } from './types'

export type LoadState = 'loading' | 'ready' | 'error'

/** The KPI library with values (GET /v1/kpis). `mine` limits it to KPIs the signed-in role owns (dashboard). */
export function useKpis(mine = false, includeRetired = false) {
  const [kpis, setKpis] = useState<Kpi[]>([])
  const [state, setState] = useState<LoadState>('loading')

  const reload = useCallback(async () => {
    try {
      setKpis(await apiRequest<Kpi[]>(mine ? '/kpis?mine=true' : includeRetired ? '/kpis?includeRetired=true' : '/kpis'))
      setState('ready')
    } catch {
      setState('error')
    }
  }, [mine, includeRetired])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  async function create(input: KpiInput): Promise<Kpi> {
    const kpi = await apiRequest<Kpi>('/kpis', { method: 'POST', body: input })
    await reload()
    return kpi
  }

  async function recordValue(id: string, input: KpiValueInput) {
    await apiRequest<Kpi>(`/kpis/${id}/values`, { method: 'POST', body: input })
    await reload()
  }

  async function update(id: string, patch: KpiPatch): Promise<Kpi> {
    const kpi = await apiRequest<Kpi>(`/kpis/${id}`, { method: 'PATCH', body: patch })
    await reload()
    return kpi
  }

  async function setRetired(id: string, retired: boolean): Promise<Kpi> {
    const kpi = await apiRequest<Kpi>(`/kpis/${id}/${retired ? 'retire' : 'restore'}`, { method: 'POST' })
    await reload()
    return kpi
  }

  return { kpis, state, reload, create, update, setRetired, recordValue }
}
