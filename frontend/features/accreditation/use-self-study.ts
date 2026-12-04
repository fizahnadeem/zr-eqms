'use client'

import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '@/lib/api/browser-client'

/** ACC-3 shapes of the API (api/app/schemas/quality.py). */
export interface SelfStudySummary {
  criterionId: string
  status: 'draft' | 'approved'
  citations: number
  updatedAt: string
}

export interface SelfStudySectionDetail {
  criterionId: string
  content: string
  citations: string[]
  /** Cited codes with no evidence record: approval waits until they are fixed. */
  missingCitations: string[]
  status: 'empty' | 'draft' | 'approved'
  updatedBy: string | null
  updatedAt: string | null
  approvedBy: string | null
  approvedAt: string | null
}

/** A framework's self-study: one section per criterion, saved and approved through the API, which audits both. */
export function useSelfStudy(frameworkId: string, criterionId: string | null) {
  const [summaries, setSummaries] = useState<SelfStudySummary[]>([])
  const [section, setSection] = useState<SelfStudySectionDetail | null>(null)
  const [failed, setFailed] = useState(false)

  const reload = useCallback(async () => {
    try {
      const [list, detail] = await Promise.all([
        apiRequest<SelfStudySummary[]>(`/frameworks/${frameworkId}/self-study`),
        criterionId ? apiRequest<SelfStudySectionDetail>(`/criteria/${criterionId}/self-study`) : Promise.resolve(null),
      ])
      setSummaries(list)
      setSection(detail)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [frameworkId, criterionId])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  async function save(content: string) {
    if (!criterionId) return
    setSection(await apiRequest<SelfStudySectionDetail>(`/criteria/${criterionId}/self-study`, { method: 'PUT', body: { content } }))
    setSummaries(await apiRequest<SelfStudySummary[]>(`/frameworks/${frameworkId}/self-study`))
  }

  async function approve() {
    if (!criterionId) return
    setSection(await apiRequest<SelfStudySectionDetail>(`/criteria/${criterionId}/self-study/approve`, { method: 'POST' }))
    setSummaries(await apiRequest<SelfStudySummary[]>(`/frameworks/${frameworkId}/self-study`))
  }

  return { summaries, section, failed, reload, save, approve }
}
