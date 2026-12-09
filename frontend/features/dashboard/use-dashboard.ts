'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from '@/features/auth/session-context'
import type { DashboardData } from '@/features/dashboard/types'
import { apiRequest } from '@/lib/api/browser-client'

/** GET /v1/dashboard: readiness, attainment by term and programme, upcoming dates. Signed out: nothing. */
export function useDashboard() {
  const live = useSession() !== null
  const [data, setData] = useState<DashboardData | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>(live ? 'loading' : 'idle')

  const reload = useCallback(async () => {
    if (!live) return
    setState('loading')
    try {
      setData(await apiRequest<DashboardData>('/dashboard'))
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

  return { live, data, state, reload }
}
