'use client'

import { AiSuggestionFrame } from '@/components/shared/ai-suggestion-frame'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { EvidenceLinkPicker } from '@/features/evidence/components/evidence-link-picker'
import type { CriterionTag, EvidenceItem, TagStatus } from '@/features/evidence/types'
import { pendingTagCount } from '@/features/evidence/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

type Decision = Exclude<TagStatus, 'suggested'>

interface EvidenceTagsProps {
  item: EvidenceItem
  canEdit: boolean
  live?: boolean
  onTagStatusChange: (tag: CriterionTag, status: Decision) => void
  onAcceptAll: () => void
  onLink?: (criterionId: string, code: string) => Promise<void> | void
}

export function EvidenceTags({ item, canEdit, live = false, onTagStatusChange, onAcceptAll, onLink }: EvidenceTagsProps) {
  const { dict, format } = useI18n()
  const copy = dict.evidence
  const pending = pendingTagCount(item)

  return (
    <section aria-labelledby="evidence-tags-heading" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 id="evidence-tags-heading" className="font-medium">
            {copy.tags.suggestions}
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.detail.tagsDescription}</p>
        </div>
        {canEdit && pending > 0 && (
          <Button size="sm" variant="outline" onClick={onAcceptAll}>
            {copy.tags.acceptAll}
          </Button>
        )}
      </div>
      {item.processing !== 'ready' && !live ? (
        <p className="text-sm text-muted-foreground">{copy.tags.waiting}</p>
      ) : item.tags.length === 0 ? (
        <p className="text-sm text-muted-foreground">{live ? copy.tags.liveNone : copy.tags.none}</p>
      ) : (
        <ul className="space-y-2">
          {item.tags.map((tag) => {
            const row = (
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="space-y-1">
                  <p className="font-mono font-medium">{tag.criterionId}</p>
                  {tag.criterionTitle && <p>{tag.criterionTitle}</p>}
                  <p className="text-muted-foreground">
                    {tag.source === 'manual'
                      ? `${tag.framework ?? ''} · ${copy.tags.manual}`
                      : format(copy.tags.confidence, { value: Math.round(tag.confidence * 100) })}
                  </p>
                </div>
                {tag.status !== 'suggested' ? (
                  <StatusBadge tone={tag.status === 'accepted' ? 'success' : 'neutral'}>
                    {tag.status === 'accepted' ? copy.tags.accepted : copy.tags.rejected}
                  </StatusBadge>
                ) : (
                  canEdit && (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => onTagStatusChange(tag, 'accepted')} aria-label={`${copy.actions.accept}: ${tag.criterionId}`}>
                        {copy.actions.accept}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => onTagStatusChange(tag, 'rejected')} aria-label={`${copy.actions.reject}: ${tag.criterionId}`}>
                        {copy.actions.reject}
                      </Button>
                    </div>
                  )
                )}
              </div>
            )
            return (
              <li key={tag.id}>
                {tag.status === 'suggested' ? (
                  <AiSuggestionFrame label={dict.common.aiSuggestion} className="p-3">
                    {row}
                  </AiSuggestionFrame>
                ) : (
                  <div className="rounded-md border border-border p-3">{row}</div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {live && canEdit && onLink && <EvidenceLinkPicker linkedCodes={item.tags.map((tag) => tag.criterionId)} onLink={onLink} />}
    </section>
  )
}
