'use client'

import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '@/lib/api/browser-client'
import type { Risk, RiskInput, RiskPatch } from './risks'

/** The university's risk register (RSK-1). Each write returns the risk; the list is reloaded so the order and the
 * heatmap stay as the server sorts and scores them. */
export function useRisks() {
  const [risks, setRisks] = useState<Risk[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  const reload = useCallback(async () => {
    try {
      setRisks(await apiRequest<Risk[]>('/risks'))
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

  async function write(request: Promise<Risk>): Promise<Risk> {
    const risk = await request
    await reload()
    return risk
  }

  return {
    risks,
    state,
    reload,
    add: (body: RiskInput) => write(apiRequest<Risk>('/risks', { method: 'POST', body })),
    update: (id: string, body: RiskPatch) => write(apiRequest<Risk>(`/risks/${id}`, { method: 'PATCH', body })),
    link: (id: string, findingId: string) => write(apiRequest<Risk>(`/risks/${id}/findings/${findingId}`, { method: 'PUT' })),
    unlink: (id: string, findingId: string) => write(apiRequest<Risk>(`/risks/${id}/findings/${findingId}`, { method: 'DELETE' })),
  }
}

export type RisksData = ReturnType<typeof useRisks>
