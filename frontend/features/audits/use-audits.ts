'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest } from '@/lib/api/browser-client'
import type {
  ActionInput,
  ActionStatus,
  AuditInput,
  AuditStatus,
  CorrectiveAction,
  FindingDetail,
  FindingSeverity,
  FindingSummary,
  OwnerOption,
  QualityAudit,
} from './types'

export type LoadState = 'loading' | 'ready' | 'error'

export interface ActionPatch {
  status?: ActionStatus
  evidenceCode?: string
  completionNote?: string
  ownerId?: string
}

/** Phase 11: accounts that can own an action (Edit right). `failed` lets the form fall back to a typed name. */
export function useActionOwners() {
  const [owners, setOwners] = useState<OwnerOption[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    apiRequest<OwnerOption[]>('/action-owners')
      .then((list) => live && setOwners(list))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])
  return { owners, failed }
}

/**
 * Audits, findings and actions (AUD-1). Every write goes to the API, which records the step in the finding's
 * history and the audit log; the open finding comes back from the write and the lists are reloaded.
 */
export function useAudits(initialFindingId: string | null) {
  const [audits, setAudits] = useState<QualityAudit[]>([])
  const [findings, setFindings] = useState<FindingSummary[]>([])
  const [actions, setActions] = useState<CorrectiveAction[]>([])
  const [finding, setFinding] = useState<FindingDetail | null>(null)
  const [state, setState] = useState<LoadState>('loading')
  const openId = useRef<string | null>(initialFindingId)

  const reload = useCallback(async () => {
    try {
      const [auditList, findingList, actionList] = await Promise.all([
        apiRequest<QualityAudit[]>('/audits'),
        apiRequest<FindingSummary[]>('/findings'),
        apiRequest<CorrectiveAction[]>('/actions'),
      ])
      setAudits(auditList)
      setFindings(findingList)
      setActions(actionList)
      const id = openId.current ?? findingList[0]?.id ?? null
      openId.current = id
      setFinding(id ? await apiRequest<FindingDetail>(`/findings/${id}`) : null)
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

  async function open(id: string) {
    openId.current = id
    setFinding(await apiRequest<FindingDetail>(`/findings/${id}`))
  }

  async function write(request: Promise<FindingDetail>) {
    const updated = await request
    openId.current = updated.id
    setFinding(updated)
    await reload()
  }

  return {
    audits,
    findings,
    actions,
    finding,
    state,
    reload,
    open,
    planAudit: async (input: AuditInput) => {
      setAudits(await apiRequest<QualityAudit[]>('/audits', { method: 'POST', body: input }))
    },
    setAuditStatus: async (id: string, status: AuditStatus) => {
      setAudits(await apiRequest<QualityAudit[]>(`/audits/${id}`, { method: 'PATCH', body: { status } }))
    },
    showRaised: (raised: FindingDetail) => write(Promise.resolve(raised)),
    updateFinding: (id: string, body: { rootCause?: string; severity?: FindingSeverity }) =>
      write(apiRequest<FindingDetail>(`/findings/${id}`, { method: 'PATCH', body })),
    addAction: (id: string, body: ActionInput) =>
      write(apiRequest<FindingDetail>(`/findings/${id}/actions`, { method: 'POST', body })),
    updateAction: (actionId: string, body: ActionPatch) =>
      write(apiRequest<FindingDetail>(`/actions/${actionId}`, { method: 'PATCH', body })),
    close: (id: string, note: string) => write(apiRequest<FindingDetail>(`/findings/${id}/close`, { method: 'POST', body: { note } })),
    reopen: (id: string, note: string) => write(apiRequest<FindingDetail>(`/findings/${id}/reopen`, { method: 'POST', body: { note } })),
  }
}

export type AuditsData = ReturnType<typeof useAudits>
