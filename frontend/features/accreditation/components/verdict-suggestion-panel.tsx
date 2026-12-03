'use client'

import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { AiSuggestionFrame } from '@/components/shared/ai-suggestion-frame'
import { EvidenceLink } from '@/components/shared/evidence-link'
import { CriterionStatusBadge } from '@/features/accreditation/components/criterion-status-badge'
import { splitAroundQuote, type CheckedSuggestion } from '@/features/accreditation/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function VerdictSuggestionPanel({ checked }: { checked: CheckedSuggestion }) {
  const { dict, format } = useI18n()
  const copy = dict.accreditation.verdict
  const { suggestion, verified, status } = checked
  const parts = verified ? splitAroundQuote(suggestion.sourceText, suggestion.quote) : null

  return (
    <AiSuggestionFrame label={dict.common.aiSuggestion}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted-foreground">{copy.suggestedVerdict}</span>
        <CriterionStatusBadge status={status} />
        <span className="text-xs text-muted-foreground">
          {format(copy.confidence, { value: Math.round(suggestion.confidence * 100) })}
        </span>
      </div>

      {suggestion.quote ? (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">{copy.quote}</h3>
          <blockquote className="border-s-2 border-brand ps-3 text-sm leading-relaxed italic">{suggestion.quote}</blockquote>
          <p
            role="status"
            className={verified ? 'flex items-center gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-warning'}
          >
            {verified ? (
              <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            )}
            {verified ? copy.verified : copy.notVerified}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{copy.noQuote}</p>
      )}

      {suggestion.sourceText && suggestion.evidenceId && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">{copy.source}</h3>
            <span className="text-xs text-muted-foreground">
              {format(copy.sourceRef, { code: suggestion.evidenceId, page: suggestion.page ?? 1 })}
            </span>
          </div>
          <p className="rounded-md border border-border bg-card p-3 text-sm leading-relaxed">
            {parts ? (
              <>
                {parts[0]}
                <mark className="rounded-sm bg-warning-subtle px-0.5 text-foreground">{parts[1]}</mark>
                {parts[2]}
              </>
            ) : (
              suggestion.sourceText
            )}
          </p>
          <EvidenceLink code={suggestion.evidenceId} label={format(copy.openEvidence, { code: suggestion.evidenceId })} />
        </div>
      )}

      <div className="space-y-1">
        <h3 className="text-sm font-medium">{copy.rationale}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{suggestion.rationale}</p>
      </div>
    </AiSuggestionFrame>
  )
}
