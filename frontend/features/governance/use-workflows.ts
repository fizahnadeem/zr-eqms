'use client'

import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '@/lib/api/browser-client'
import type { TemplateInput, WorkflowRun, WorkflowTemplate } from './workflows'

const BASE = '/governance/workflows'

/** Templates and runs. Each write reloads both, as the server orders them. */
export function useWorkflows() {
  const [templates, setTemplates] = useState<WorkflowTemplate[]>([])
  const [runs, setRuns] = useState<WorkflowRun[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  const reload = useCallback(async () => {
    try {
      const [templateList, runList] = await Promise.all([
        apiRequest<WorkflowTemplate[]>(`${BASE}/templates`),
        apiRequest<WorkflowRun[]>(`${BASE}/runs`),
      ])
      setTemplates(templateList)
      setRuns(runList)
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
    templates,
    runs,
    state,
    reload,
    saveTemplate: (body: TemplateInput, id?: string) =>
      write(apiRequest<WorkflowTemplate[]>(id ? `${BASE}/templates/${id}` : `${BASE}/templates`, { method: id ? 'PUT' : 'POST', body })),
    start: (body: { templateId: string; targetCode: string; title: string }) =>
      write(apiRequest<WorkflowRun>(`${BASE}/runs`, { method: 'POST', body })),
    decide: (id: string, body: { decision: 'approved' | 'returned'; note: string }) =>
      write(apiRequest<WorkflowRun>(`${BASE}/runs/${id}/decision`, { method: 'POST', body })),
    cancel: (id: string) => write(apiRequest<WorkflowRun>(`${BASE}/runs/${id}/cancel`, { method: 'POST' })),
  }
}
