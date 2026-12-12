'use client'

import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '@/lib/api/browser-client'
import type { DatasetInfo, ReportDefinition, ReportResult, SavedReport } from './types'

/** The dataset catalogue and the university's saved reports. Running and exporting go straight to the API. */
export function useReports() {
  const [datasets, setDatasets] = useState<DatasetInfo[]>([])
  const [saved, setSaved] = useState<SavedReport[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  const reload = useCallback(async () => {
    try {
      const [catalogue, reports] = await Promise.all([
        apiRequest<DatasetInfo[]>('/reports/datasets'),
        apiRequest<SavedReport[]>('/reports/saved'),
      ])
      setDatasets(catalogue)
      setSaved(reports)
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

  async function write<T>(request: Promise<T>): Promise<T> {
    const result = await request
    await reload()
    return result
  }

  return {
    datasets,
    saved,
    state,
    reload,
    run: (body: ReportDefinition) => apiRequest<ReportResult>('/reports/run', { method: 'POST', body }),
    exportCsv: (body: ReportDefinition) => apiRequest<string>('/reports/export', { method: 'POST', body, text: true }),
    save: (name: string, definition: ReportDefinition, id?: string) =>
      write(apiRequest<SavedReport>(id ? `/reports/saved/${id}` : '/reports/saved', { method: id ? 'PUT' : 'POST', body: { name, definition } })),
    remove: (id: string) => write(apiRequest<void>(`/reports/saved/${id}`, { method: 'DELETE' })),
  }
}
