'use client'

import { useState } from 'react'
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EvidenceAnalysisPanel } from '@/features/evidence/components/evidence-analysis'
import { EvidenceTags } from '@/features/evidence/components/evidence-tags'
import { EvidenceText } from '@/features/evidence/components/evidence-text'
import { EvidenceVersions } from '@/features/evidence/components/evidence-versions'
import { ProcessingBadge } from '@/features/evidence/components/processing-badge'
import type { CriterionTag, EvidenceItem, EvidenceText as EvidenceTextData, ExpiryState, TagStatus } from '@/features/evidence/types'
import { expiryStateOf } from '@/features/evidence/utils'
import { formatDate, formatNumber } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

export const EXPIRY_TONE: Record<ExpiryState, StatusTone> = {
  valid: 'success',
  expiring: 'warning',
  expired: 'danger',
  none: 'neutral',
}

interface EvidenceDetailProps {
  item: EvidenceItem
  canEdit: boolean
  /** Live record from the API: shows extracted text and lets editors link criteria. */
  live?: boolean
  onTagStatusChange: (tag: CriterionTag, status: Exclude<TagStatus, 'suggested'>) => void
  onAcceptAllTags: () => void
  onLink?: (criterionId: string, code: string) => Promise<void> | void
  loadText?: (code: string) => Promise<EvidenceTextData>
  onNewVersion: () => void
  onDelete: () => void
}

export function EvidenceDetail(props: EvidenceDetailProps) {
  const { item, canEdit, live = false, onTagStatusChange, onAcceptAllTags, onLink, loadText, onNewVersion, onDelete } = props
  const { dict, format, locale } = useI18n()
  const copy = dict.evidence
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const state = expiryStateOf(item)

  return (
    <Card aria-label={item.title}>
      <CardHeader>
        <CardTitle className="text-balance">
          <h2>{item.title}</h2>
        </CardTitle>
        <CardDescription>
          {item.id} · {copy.types[item.type]}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div className="space-y-1">
            <dt className="text-muted-foreground">{copy.filters.program}</dt>
            <dd>{item.program}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-muted-foreground">{copy.detail.file}</dt>
            <dd className="break-all">
              {item.fileName}
              <span className="block text-muted-foreground">{format(copy.detail.size, { size: formatNumber(item.sizeKb, locale) })}</span>
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-muted-foreground">{copy.detail.pipeline}</dt>
            <dd className="space-y-1">
              <ProcessingBadge status={item.processing} />
              {item.processing === 'failed' && item.processingError && (
                <span className="block text-xs text-destructive">
                  {format(copy.detail.failedReason, {
                    reason: copy.errors[item.processingError as keyof typeof copy.errors] ?? item.processingError,
                  })}
                </span>
              )}
              {item.pageCount && item.pageCount > 1 ? (
                <span className="block text-xs text-muted-foreground">{format(copy.detail.pages, { count: item.pageCount })}</span>
              ) : null}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-muted-foreground">{copy.detail.language}</dt>
            <dd>
              <span className="block">{copy.language[item.language ?? 'pending']}</span>
              {item.scanned && <span className="block text-xs text-muted-foreground">{copy.detail.scanned}</span>}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-muted-foreground">{copy.columns.expiry}</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <span>{item.expiresOn ? format(copy.detail.expiresOn, { date: formatDate(item.expiresOn, locale) }) : copy.detail.noExpiry}</span>
              <StatusBadge tone={EXPIRY_TONE[state]}>{copy.status[state]}</StatusBadge>
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-muted-foreground">{copy.columns.uploaded}</dt>
            <dd>{formatDate(item.uploadedAt, locale)}</dd>
          </div>
        </dl>

        {live && item.analysis && <EvidenceAnalysisPanel analysis={item.analysis} />}
        <EvidenceVersions item={item} canEdit={canEdit} onNewVersion={onNewVersion} />
        <EvidenceTags
          item={item}
          canEdit={canEdit}
          live={live}
          onTagStatusChange={onTagStatusChange}
          onAcceptAll={onAcceptAllTags}
          onLink={onLink}
        />
        {live && loadText && item.processing === 'ready' && <EvidenceText code={item.id} load={loadText} />}

        {canEdit && (
          <section aria-label={copy.actions.delete} className="border-t border-border pt-4">
            {confirmingDelete ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">{copy.deleteConfirm}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="destructive" onClick={onDelete}>
                    {copy.actions.confirmDelete}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setConfirmingDelete(false)}>
                    {copy.actions.cancel}
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmingDelete(true)}>
                {copy.actions.delete}
              </Button>
            )}
          </section>
        )}
      </CardContent>
    </Card>
  )
}
