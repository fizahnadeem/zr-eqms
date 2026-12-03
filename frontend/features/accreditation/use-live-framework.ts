'use client'

import { useCallback, useEffect, useState } from 'react'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import type { EvaluateResult } from './live-types'
import type { ImportedFramework } from './use-imported-frameworks'

export type LiveLoadState = 'loading' | 'ready' | 'error' | 'notFound'

/** How often the page refreshes while the worker is still evaluating criteria. */
export const EVALUATION_POLL_MS = 3000

/** One imported framework with live criterion status (GET /v1/frameworks/{id}); refreshes while evaluating. */
export function useLiveFramework(id: string) {
  const [framework, setFramework] = useState<ImportedFramework | null>(null)
  const [state, setState] = useState<LiveLoadState>('loading')

  const refresh = useCallback(async () => {
    setFramework(await apiRequest<ImportedFramework>(`/frameworks/${id}`))
  }, [id])

  const reload = useCallback(async () => {
    setState('loading')
    try {
      await refresh()
      setState('ready')
    } catch (error) {
      setState(error instanceof ApiError && error.status === 404 ? 'notFound' : 'error')
    }
  }, [refresh])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  const evaluating = framework?.criteria.some((criterion) => criterion.evaluating) ?? false
  useEffect(() => {
    if (!evaluating) return
    const timer = window.setTimeout(() => void refresh().catch(() => undefined), EVALUATION_POLL_MS)
    return () => window.clearTimeout(timer)
  }, [evaluating, framework, refresh])

  async function evaluateAll(): Promise<EvaluateResult> {
    const result = await apiRequest<EvaluateResult>(`/frameworks/${id}/evaluate`, { method: 'POST' })
    await refresh()
    return result
  }

  return { framework, state, reload, evaluating, evaluateAll }
}
