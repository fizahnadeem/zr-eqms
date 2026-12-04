'use client'

import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '@/lib/api/browser-client'
import type { Survey, SurveyInput, SurveyResults, SurveyStatus } from './types'

export type LoadState = 'loading' | 'ready' | 'error'

/** The university's surveys (GET /v1/surveys). Writes go to the API, which audits them; the list is then reloaded. */
export function useSurveys() {
  const [surveys, setSurveys] = useState<Survey[]>([])
  const [state, setState] = useState<LoadState>('loading')

  const reload = useCallback(async () => {
    try {
      setSurveys(await apiRequest<Survey[]>('/surveys'))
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

  async function create(input: SurveyInput): Promise<Survey> {
    const survey = await apiRequest<Survey>('/surveys', { method: 'POST', body: input })
    await reload()
    return survey
  }

  async function update(id: string, input: SurveyInput) {
    await apiRequest<Survey>(`/surveys/${id}`, { method: 'PUT', body: input })
    await reload()
  }

  async function setStatus(id: string, status: SurveyStatus) {
    await apiRequest<Survey>(`/surveys/${id}/status`, { method: 'POST', body: { status } })
    await reload()
  }

  return { surveys, state, reload, create, update, setStatus }
}

/** One survey's analysed answers (GET /v1/surveys/{id}/results). */
export function useSurveyResults(surveyId: string, responses: number) {
  const [results, setResults] = useState<SurveyResults | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    apiRequest<SurveyResults>(`/surveys/${surveyId}/results`)
      .then((body) => current && (setResults(body), setFailed(false)))
      .catch(() => current && setFailed(true))
    return () => {
      current = false
    }
    // The response count changes when the list reloads: fetch the results again then.
  }, [surveyId, responses, attempt])

  return { results, failed, retry: () => setAttempt((value) => value + 1) }
}
