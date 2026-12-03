'use client'

import { AiSuggestionFrame } from '@/components/shared/ai-suggestion-frame'
import type { EvidenceAnalysis } from '@/features/evidence/types'
import { useI18n } from '@/lib/i18n/i18n-context'

/** AI-1: what the model read the document as. A suggestion only; the record's own fields never change. */
export function EvidenceAnalysisPanel({ analysis }: { analysis: EvidenceAnalysis }) {
  const { dict, format } = useI18n()
  const copy = dict.evidence.analysis

  if (analysis.status === 'queued' || analysis.status === 'running') {
    return (
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {analysis.status === 'queued' ? copy.queued : copy.running}
      </p>
    )
  }
  if (analysis.status === 'failed') {
    return <p className="text-sm text-warning">{format(copy.failed, { code: analysis.errorCode ?? '' })}</p>
  }

  return (
    <section aria-label={copy.title}>
      <AiSuggestionFrame label={copy.title}>
        {analysis.summary && (
          <p dir="auto" className="text-sm leading-relaxed">
            {analysis.summary}
          </p>
        )}
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {analysis.documentType && (
            <div className="space-y-0.5">
              <dt className="text-muted-foreground">{copy.type}</dt>
              <dd>{dict.evidence.types[analysis.documentType]}</dd>
            </div>
          )}
          {analysis.academicYear && (
            <div className="space-y-0.5">
              <dt className="text-muted-foreground">{copy.year}</dt>
              <dd className="tabular-nums">{analysis.academicYear}</dd>
            </div>
          )}
        </dl>
        {analysis.topics.length > 0 && (
          <div className="space-y-1 text-sm">
            <p className="text-muted-foreground">{copy.topics}</p>
            <ul className="flex flex-wrap gap-1.5">
              {analysis.topics.map((topic) => (
                <li key={topic} dir="auto" className="rounded-sm bg-muted px-2 py-0.5 text-xs">
                  {topic}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{copy.note}</p>
      </AiSuggestionFrame>
    </section>
  )
}
