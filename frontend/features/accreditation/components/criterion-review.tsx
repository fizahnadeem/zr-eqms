'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CriterionStatusBadge } from '@/features/accreditation/components/criterion-status-badge'
import { VerdictReviewForm } from '@/features/accreditation/components/verdict-review-form'
import { VerdictSuggestionPanel } from '@/features/accreditation/components/verdict-suggestion-panel'
import type { Criterion, Framework } from '@/features/accreditation/types'
import { applyReviews, checkSuggestion } from '@/features/accreditation/utils'
import { suggestionFor } from '@/features/accreditation/verdicts'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { useEqmsStore } from '@/lib/store/eqms-store'

export function CriterionReview({ framework, criterion }: { framework: Framework; criterion: Criterion }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.accreditation.verdict
  const review = useEqmsStore((state) => state.reviews[criterion.id])
  const current = applyReviews([criterion], review ? { [criterion.id]: review } : {})[0]
  const suggestion = suggestionFor(criterion.id)
  const checked = suggestion ? checkSuggestion(suggestion) : null

  return (
    <div className="space-y-6">
      <Link
        href={`/accreditation/${framework.id}`}
        className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
        {format(copy.back, { framework: framework.name })}
      </Link>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        {checked ? (
          <VerdictSuggestionPanel checked={checked} />
        ) : (
          <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">{copy.noSuggestion}</p>
        )}

        <Card>
          <CardHeader>
            <CardTitle>{copy.decisionTitle}</CardTitle>
            <CardDescription>{copy.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{copy.currentStatus}</span>
              <CriterionStatusBadge status={current.status} />
            </div>
            {review ? (
              <p role="status" className="text-sm">
                {format(copy.reviewed, {
                  decision: copy.decisions[review.decision],
                  role: dict.shell.roles[review.reviewer],
                  date: formatDate(review.at.slice(0, 10), locale),
                })}
                {review.note && <span className="block text-muted-foreground">{review.note}</span>}
              </p>
            ) : (
              checked && <p className="text-sm text-brand">{copy.pending}</p>
            )}
            {checked && (
              <VerdictReviewForm
                key={review?.at ?? 'new'}
                criterionId={criterion.id}
                suggestedStatus={checked.status}
                currentStatus={criterion.status}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
