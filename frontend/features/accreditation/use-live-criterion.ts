'use client'

import { useCallback, useEffect, useState } from 'react'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import type { LiveCriterionDetail } from './live-types'
import type { CriterionStatus, ReviewDecision } from './types'
import { EVALUATION_POLL_MS, type LiveLoadState } from './use-live-framework'

/** One criterion with its latest AI verdict and review history (GET /v1/criteria/{id}); refreshes while evaluating. */
export function useLiveCriterion(id: string) {
  const [detail, setDetail] = useState<LiveCriterionDetail | null>(null)
  const [state, setState] = useState<LiveLoadState>('loading')

  const refresh = useCallback(async () => {
    setDetail(await apiRequest<LiveCriterionDetail>(`/criteria/${id}`))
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

  const evaluating = detail?.evaluation.status === 'queued' || detail?.evaluation.status === 'running'
  useEffect(() => {
    if (!evaluating) return
    const timer = window.setTimeout(() => void refresh().catch(() => undefined), EVALUATION_POLL_MS)
    return () => window.clearTimeout(timer)
  }, [evaluating, detail, refresh])

  async function evaluate() {
    await apiRequest(`/criteria/${id}/evaluate`, { method: 'POST' })
    await refresh()
  }

  async function review(decision: ReviewDecision, finalStatus: CriterionStatus, note: string) {
    const body = { decision, finalStatus: decision === 'changed' ? finalStatus : undefined, note, verdictId: detail?.verdict?.id }
    setDetail(await apiRequest<LiveCriterionDetail>(`/criteria/${id}/reviews`, { method: 'POST', body }))
  }

  return { detail, state, reload, evaluating, evaluate, review }
}
