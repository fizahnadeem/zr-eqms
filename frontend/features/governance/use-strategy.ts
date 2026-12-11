'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Kpi } from '@/features/kpis/types'
import { apiRequest } from '@/lib/api/browser-client'
import type { GoalInput, GoalUpdate, StrategicGoal } from './strategy'

/** Strategic goals and the KPIs that can measure them. Each write reloads the list, as the server orders it. */
export function useStrategy() {
  const [goals, setGoals] = useState<StrategicGoal[]>([])
  const [kpis, setKpis] = useState<Kpi[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  const reload = useCallback(async () => {
    try {
      const [goalList, kpiList] = await Promise.all([
        apiRequest<StrategicGoal[]>('/governance/strategy'),
        apiRequest<Kpi[]>('/kpis'),
      ])
      setGoals(goalList)
      setKpis(kpiList)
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

  async function write(request: Promise<StrategicGoal>): Promise<StrategicGoal> {
    const goal = await request
    await reload()
    return goal
  }

  return {
    goals,
    kpis,
    state,
    reload,
    add: (body: GoalInput) => write(apiRequest<StrategicGoal>('/governance/strategy', { method: 'POST', body })),
    update: (id: string, body: GoalUpdate) => write(apiRequest<StrategicGoal>(`/governance/strategy/${id}`, { method: 'PUT', body })),
    link: (id: string, kpiId: string) => write(apiRequest<StrategicGoal>(`/governance/strategy/${id}/kpis/${kpiId}`, { method: 'PUT' })),
    unlink: (id: string, kpiId: string) => write(apiRequest<StrategicGoal>(`/governance/strategy/${id}/kpis/${kpiId}`, { method: 'DELETE' })),
  }
}
