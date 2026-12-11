'use client'

import { useCallback, useEffect, useState } from 'react'
import type { CriterionTag, EvidenceInput, EvidenceItem, EvidenceText, TagStatus } from '@/features/evidence/types'
import { useSession } from '@/features/auth/session-context'
import type { ProgramSummary } from '@/features/outcomes/types'
import { matchProgramId } from '@/features/evidence/utils'
import { apiRequest } from '@/lib/api/browser-client'
import { addEvidence, addEvidenceVersion, deleteEvidence, setTagStatus } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'

type LoadState = 'loading' | 'ready' | 'error'
type Decision = Exclude<TagStatus, 'suggested'>

/** How often the list is refreshed while a file is still being processed on the server. */
const POLL_MS = 3000

function uploadForm(input: EvidenceInput, isVersion: boolean, programId: string | null = null): FormData {
  const form = new FormData()
  if (input.file) form.append('file', input.file)
  if (!isVersion) {
    form.append('title', input.title)
    form.append('type', input.type)
    form.append('program', input.program)
    if (programId) form.append('programId', programId)
  }
  form.append('owner', input.owner)
  if (input.expiresOn) form.append('expiresOn', input.expiresOn)
  form.append('note', input.note)
  return form
}

/**
 * Evidence for the Evidence Library. Signed in: the API, which stores the file, extracts its text on the
 * worker and audits every change; the list refreshes while files are processing. Demo mode: the client store.
 */
export function useEvidenceData() {
  const live = useSession() !== null
  const storeItems = useEqmsStore((state) => state.evidence)
  const [items, setItems] = useState<EvidenceItem[]>([])
  const [state, setState] = useState<LoadState>(live ? 'loading' : 'ready')

  const refresh = useCallback(async () => {
    setItems(await apiRequest<EvidenceItem[]>('/evidence'))
  }, [])

  const reload = useCallback(async () => {
    if (!live) return
    setState('loading')
    try {
      await refresh()
      setState('ready')
    } catch {
      setState('error')
    }
  }, [live, refresh])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  // Also while the AI analysis runs, so suggested criteria appear without a reload.
  const processing =
    live &&
    items.some(
      (item) =>
        item.processing === 'queued' ||
        item.processing === 'processing' ||
        item.analysis?.status === 'queued' ||
        item.analysis?.status === 'running',
    )
  useEffect(() => {
    if (!processing) return
    const timer = window.setTimeout(() => void refresh().catch(() => undefined), POLL_MS)
    return () => window.clearTimeout(timer)
  }, [processing, items, refresh])

  function replace(updated: EvidenceItem) {
    setItems((current) => {
      const others = current.filter((item) => item.id !== updated.id)
      return [...others, updated].sort((a, b) => a.id.localeCompare(b.id))
    })
  }

  /** Returns the new record's code. */
  async function upload(input: EvidenceInput): Promise<string> {
    if (!live) return addEvidence(input)
    const programs = await apiRequest<ProgramSummary[]>('/programs').catch(() => [])
    const programId = matchProgramId(input.program, programs)
    const created = await apiRequest<EvidenceItem>('/evidence', { method: 'POST', form: uploadForm(input, false, programId) })
    replace(created)
    return created.id
  }

  async function uploadVersion(item: EvidenceItem, input: EvidenceInput) {
    if (!live) return addEvidenceVersion(item.id, input)
    replace(await apiRequest<EvidenceItem>(`/evidence/${item.id}/versions`, { method: 'POST', form: uploadForm(input, true) }))
  }

  async function remove(item: EvidenceItem) {
    if (!live) return deleteEvidence(item.id)
    await apiRequest(`/evidence/${item.id}`, { method: 'DELETE' })
    setItems((current) => current.filter((other) => other.id !== item.id))
  }

  async function decideTag(item: EvidenceItem, tag: CriterionTag, status: Decision) {
    if (!live) return setTagStatus(item.id, tag.id, tag.criterionId, status)
    replace(await apiRequest<EvidenceItem>(`/evidence/${item.id}/tags/${tag.id}`, { method: 'PATCH', body: { status } }))
  }

  async function link(item: EvidenceItem, criterionId: string) {
    replace(await apiRequest<EvidenceItem>(`/evidence/${item.id}/tags`, { method: 'POST', body: { criterionId } }))
  }

  return {
    live,
    items: live ? items : storeItems,
    state,
    reload,
    upload,
    uploadVersion,
    remove,
    decideTag,
    link,
    loadText: (code: string) => apiRequest<EvidenceText>(`/evidence/${code}/text`),
  }
}
