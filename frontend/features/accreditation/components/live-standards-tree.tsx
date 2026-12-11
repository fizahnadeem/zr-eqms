'use client'

import Link from 'next/link'
import { EvidenceLink } from '@/components/shared/evidence-link'
import { StatusBadge } from '@/components/shared/status-badge'
import { CriterionStatusBadge } from '@/features/accreditation/components/criterion-status-badge'
import type { LiveCriterion } from '@/features/accreditation/live-types'
import { toCriterion } from '@/features/accreditation/live-utils'
import { readinessScore } from '@/features/accreditation/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

function LiveCriterionRow({ frameworkId, criterion }: { frameworkId: string; criterion: LiveCriterion }) {
  const { dict } = useI18n()
  const copy = dict.accreditation.detail
  const live = dict.accreditation.live

  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="font-mono text-xs text-muted-foreground">{criterion.code}</p>
          <p className="font-medium">{criterion.title}</p>
        </div>
        <CriterionStatusBadge status={criterion.status} />
      </div>
      <div className="space-y-1.5 text-sm">
        <p className="text-muted-foreground">{copy.linkedEvidence}</p>
        {criterion.evidenceIds.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {criterion.evidenceIds.map((code) => (
              <li key={code}>
                <EvidenceLink code={code} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{copy.noEvidence}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {criterion.evaluating && <StatusBadge tone="neutral">{live.evaluating}</StatusBadge>}
        {criterion.awaitingReview && <StatusBadge tone="brand">{copy.awaitingReview}</StatusBadge>}
        {criterion.newEvidence && !criterion.evaluating && <StatusBadge tone="warning">{live.newEvidence}</StatusBadge>}
        <Link
          href={`/accreditation/${frameworkId}/${criterion.id}`}
          aria-label={`${copy.reviewVerdict}: ${criterion.code}`}
          className="rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {copy.reviewVerdict}
        </Link>
      </div>
    </li>
  )
}

/** Imported criteria grouped by standard, in import order, with live status (ACC-2). */
export function LiveStandardsTree({ frameworkId, criteria }: { frameworkId: string; criteria: LiveCriterion[] }) {
  const { dict } = useI18n()
  const copy = dict.accreditation.detail
  const standards = new Map<string, LiveCriterion[]>()
  for (const criterion of criteria) standards.set(criterion.standard, [...(standards.get(criterion.standard) ?? []), criterion])

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="font-medium">{copy.standardsTitle}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.standardsDescription}</p>
      </div>
      <ol className="space-y-6" aria-label={copy.standardsTitle}>
        {[...standards].map(([standard, items]) => (
          <li key={standard} className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">{standard}</h3>
              <span className="text-sm tabular-nums text-muted-foreground">{readinessScore(items.map(toCriterion))}%</span>
            </div>
            <ol className="divide-y divide-border rounded-lg border border-border bg-card">
              {items.map((criterion) => (
                <LiveCriterionRow key={criterion.id} frameworkId={frameworkId} criterion={criterion} />
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </div>
  )
}
