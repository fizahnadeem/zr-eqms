'use client'

import { useCallback, useEffect, useState } from 'react'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import type { CourseFileDetail, CourseFileSummary, ReportDraft } from './types'

export type CourseFilesLoadState = 'loading' | 'ready' | 'error' | 'notFound'

/** Every course file of the university (GET /v1/course-files). */
export function useCourseFiles() {
  const [files, setFiles] = useState<CourseFileSummary[]>([])
  const [state, setState] = useState<CourseFilesLoadState>('loading')

  const reload = useCallback(async () => {
    setState('loading')
    try {
      setFiles(await apiRequest<CourseFileSummary[]>('/course-files'))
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

  return { files, state, reload }
}

/**
 * One course file (GET /v1/course-files/{courseId}) and its writes: checklist, report, draft and approval.
 * The server refuses changes once the file is approved; every write is audited there.
 */
export function useCourseFile(courseId: string) {
  const [file, setFile] = useState<CourseFileDetail | null>(null)
  const [state, setState] = useState<CourseFilesLoadState>('loading')

  const refresh = useCallback(async () => {
    setFile(await apiRequest<CourseFileDetail>(`/course-files/${courseId}`))
  }, [courseId])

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

  /** Ticks at once; the server's answer (who and when, or a refusal) replaces the guess. */
  async function setItem(key: string, done: boolean) {
    setFile((current) =>
      current && { ...current, items: current.items.map((item) => (item.key === key ? { ...item, done } : item)) },
    )
    try {
      await apiRequest(`/course-files/${courseId}/items/${key}`, { method: 'PATCH', body: { done } })
    } finally {
      await refresh().catch(() => undefined)
    }
  }

  async function saveReport(narrative: string, sources: string[]) {
    await apiRequest(`/course-files/${courseId}/report`, { method: 'PUT', body: { narrative, sources } })
    await refresh()
  }

  function draftReport(locale: 'en' | 'ar') {
    return apiRequest<ReportDraft>(`/course-files/${courseId}/report/draft`, { method: 'POST', body: { locale } })
  }

  async function approve() {
    await apiRequest(`/course-files/${courseId}/report/approve`, { method: 'POST' })
    await refresh()
  }

  /** Phase 11: links an evidence record to a checklist item ('' removes the link). */
  async function setEvidence(key: string, evidenceCode: string) {
    await apiRequest(`/course-files/${courseId}/items/${key}`, { method: 'PATCH', body: { evidenceCode } })
    await refresh()
  }

  /** Phase 11: an approver reopens an approved file with a note (audited). */
  async function reopen(note: string) {
    await apiRequest(`/course-files/${courseId}/reopen`, { method: 'POST', body: { note } })
    await refresh()
  }

  return { file, state, reload, setItem, setEvidence, saveReport, draftReport, approve, reopen }
}
