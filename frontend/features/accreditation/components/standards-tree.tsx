'use client'

import Link from 'next/link'
import { EvidenceLink } from '@/components/shared/evidence-link'
import { StatusBadge } from '@/components/shared/status-badge'
import { CriterionStatusBadge } from '@/features/accreditation/components/criterion-status-badge'
import type { Criterion, Framework } from '@/features/accreditation/types'
import { useEffectiveCriteria } from '@/features/accreditation/use-effective-criteria'
import { groupByStandard, readinessScore } from '@/features/accreditation/utils'
import { suggestionFor } from '@/features/accreditation/verdicts'
import { useI18n } from '@/lib/i18n/i18n-context'
import { useEqmsStore } from '@/lib/store/eqms-store'

function CriterionRow({ frameworkId, criterion }: { frameworkId: string; criterion: Criterion }) {
  const { dict } = useI18n()
  const copy = dict.accreditation.detail
  const review = useEqmsStore((state) => state.reviews[criterion.id])
  const hasSuggestion = suggestionFor(criterion.id) !== undefined

  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="font-mono text-xs text-muted-foreground">{criterion.id}</p>
          <p className="font-medium">{criterion.title}</p>
        </div>
        <CriterionStatusBadge status={criterion.status} />
      </div>
      <div className="space-y-1.5 text-sm">
        <p className="text-muted-foreground">{copy.linkedEvidence}</p>
        {criterion.evidenceIds.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {criterion.evidenceIds.map((evidenceId) => (
              <li key={evidenceId}>
                <EvidenceLink code={evidenceId} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{copy.noEvidence}</p>
        )}
      </div>
      {criterion.gap && (
        <p className="text-sm">
          <span className="font-medium">{copy.gap}:</span> {criterion.gap}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {hasSuggestion && !review && <StatusBadge tone="brand">{copy.awaitingReview}</StatusBadge>}
        {review && <StatusBadge tone="neutral">{copy.reviewed}</StatusBadge>}
        <Link
          href={`/accreditation/${frameworkId}/${encodeURIComponent(criterion.id)}`}
          aria-label={`${copy.reviewVerdict}: ${criterion.id}`}
          className="rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {copy.reviewVerdict}
        </Link>
      </div>
    </li>
  )
}

export function StandardsTree({ framework }: { framework: Framework }) {
  const { dict } = useI18n()
  const copy = dict.accreditation.detail
  const criteria = useEffectiveCriteria(framework.criteria)
  const standards = [...groupByStandard(criteria)]
  const openGaps = criteria.filter((criterion) => criterion.gap && criterion.status !== 'met')

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h2 className="font-medium">{copy.standardsTitle}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.standardsDescription}</p>
      </div>

      <ol className="space-y-6" aria-label={copy.standardsTitle}>
        {standards.map(([standard, items]) => (
          <li key={standard} className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">{standard}</h3>
              <span className="text-sm tabular-nums text-muted-foreground">{readinessScore(items)}%</span>
            </div>
            <ol className="divide-y divide-border rounded-lg border border-border bg-card">
              {items.map((criterion) => (
                <CriterionRow key={criterion.id} frameworkId={framework.id} criterion={criterion} />
              ))}
            </ol>
          </li>
        ))}
      </ol>

      <section aria-labelledby="open-gaps-heading" className="space-y-3">
        <h2 id="open-gaps-heading" className="font-medium">
          {copy.gapsTitle}
        </h2>
        {openGaps.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noGaps}</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {openGaps.map((criterion) => (
              <li key={criterion.id} className="rounded-md border border-border p-3">
                <span className="font-mono text-xs text-muted-foreground">{criterion.id}</span> {criterion.gap}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
