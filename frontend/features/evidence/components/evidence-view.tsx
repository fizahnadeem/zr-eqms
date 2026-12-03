'use client'

import { useSearchParams } from 'next/navigation'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { TablePagination } from '@/components/shared/table-pagination'
import { Button } from '@/components/ui/button'
import { EvidenceDetail } from '@/features/evidence/components/evidence-detail'
import { EvidenceFilterBar } from '@/features/evidence/components/evidence-filter-bar'
import { EvidenceTable } from '@/features/evidence/components/evidence-table'
import { UploadEvidenceDialog } from '@/features/evidence/components/upload-evidence-dialog'
import { DEFAULT_EVIDENCE_QUERY, filterEvidence, sortEvidence, type EvidenceQuery } from '@/features/evidence/filter'
import { SUGGESTED_CRITERIA_BY_TYPE } from '@/features/evidence/data'
import type { CriterionTag, EvidenceInput, TagStatus } from '@/features/evidence/types'
import { useEvidenceData } from '@/features/evidence/use-evidence-data'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { finishProcessing } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'

const PAGE_SIZE = 10
/** Demo mode only: simulated duration of the worker's text extraction. */
const PROCESSING_DELAY_MS = 1500

type DialogState = { kind: 'new' } | { kind: 'version' } | null

export function EvidenceView() {
  const { dict, format } = useI18n()
  const copy = dict.evidence
  const { canEdit } = usePermissions()
  const searchParams = useSearchParams()
  const data = useEvidenceData()
  const evidence = data.items
  // Sample program names seed the upload form's choices, so a new university has options from the start.
  const samplePrograms = useEqmsStore((state) => state.evidence)
  const [query, setQuery] = useState<EvidenceQuery>(DEFAULT_EVIDENCE_QUERY)
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'))
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<DialogState>(null)

  const programs = useMemo(
    () => [...new Set([...evidence, ...samplePrograms].map((item) => item.program))].sort(),
    [evidence, samplePrograms],
  )
  const filtered = useMemo(() => sortEvidence(filterEvidence(evidence, query), { key: 'id', direction: 'asc' }), [evidence, query])
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const selected = evidence.find((item) => item.id === selectedId) ?? null

  async function run(action: () => Promise<unknown> | unknown, success: string) {
    try {
      await action()
      toast.success(success)
    } catch {
      toast.error(copy.changeFailed)
    }
  }

  function handleTagStatus(tag: CriterionTag, status: Exclude<TagStatus, 'suggested'>) {
    if (selected) void run(() => data.decideTag(selected, tag, status), status === 'accepted' ? copy.tags.accepted : copy.tags.rejected)
  }

  function handleAcceptAll() {
    if (!selected) return
    const pending = selected.tags.filter((tag) => tag.status === 'suggested')
    void run(async () => {
      for (const tag of pending) await data.decideTag(selected, tag, 'accepted')
    }, copy.tags.accepted)
  }

  function handleDelete() {
    if (!selected) return
    void run(async () => {
      await data.remove(selected)
      setSelectedId(null)
    }, copy.deleted)
  }

  /** Throws on failure so the dialog can stay open and show the reason. */
  async function handleSubmit(input: EvidenceInput) {
    if (dialog?.kind === 'version' && selected) {
      await data.uploadVersion(selected, input)
      toast.success(format(copy.versions.versionUploaded, { version: selected.versions.length + 1 }))
      return
    }
    const id = await data.upload(input)
    setQuery(DEFAULT_EVIDENCE_QUERY)
    setSelectedId(id)
    if (data.live) {
      toast.info(format(copy.upload.queuedNotice, { code: id }))
      return
    }
    toast.info(format(copy.upload.processingNotice, { code: id }))
    window.setTimeout(() => {
      finishProcessing(id)
      toast.success(format(copy.upload.processed, { code: id, count: SUGGESTED_CRITERIA_BY_TYPE[input.type].length }))
    }, PROCESSING_DELAY_MS)
  }

  if (data.state === 'error') {
    return (
      <div role="alert" className="space-y-3 rounded-lg border border-border bg-card p-5 text-sm">
        <p>{copy.loadFailed}</p>
        <Button variant="outline" size="sm" onClick={() => void data.reload()}>
          {copy.retry}
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4" aria-busy={data.state === 'loading' || undefined}>
      {data.live && <ReadOnlyNotice message={copy.liveNotice} />}
      {!canEdit && <ReadOnlyNotice />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {format(copy.count, { count: filtered.length })}
        </p>
        {canEdit && <Button onClick={() => setDialog({ kind: 'new' })}>{copy.upload.title}</Button>}
      </div>

      <EvidenceFilterBar
        query={query}
        programs={programs}
        onChange={(next) => {
          setQuery(next)
          setPage(1)
        }}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start">
        <div className="min-w-0 space-y-3">
          <EvidenceTable items={visible} selectedId={selectedId} onSelect={setSelectedId} />
          {filtered.length > PAGE_SIZE && (
            <TablePagination page={currentPage} pageCount={pageCount} total={filtered.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
          )}
        </div>
        {selected ? (
          <EvidenceDetail
            key={selected.id}
            item={selected}
            canEdit={canEdit}
            live={data.live}
            onTagStatusChange={handleTagStatus}
            onAcceptAllTags={handleAcceptAll}
            onLink={(criterionId, code) => run(() => data.link(selected, criterionId), format(copy.tags.linked, { code }))}
            loadText={data.loadText}
            onNewVersion={() => setDialog({ kind: 'version' })}
            onDelete={handleDelete}
          />
        ) : (
          <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">{copy.noSelection}</p>
        )}
      </div>

      {dialog && (
        <UploadEvidenceDialog
          programs={programs}
          existing={dialog.kind === 'version' ? selected : null}
          onSubmit={handleSubmit}
          onOpenChange={(open) => {
            if (!open) setDialog(null)
          }}
        />
      )}
    </div>
  )
}
