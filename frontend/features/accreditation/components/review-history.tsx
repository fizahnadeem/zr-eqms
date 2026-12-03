'use client'

import type { LiveReview } from '@/features/accreditation/live-types'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import type { RoleId } from '@/lib/permissions'

/** Every human decision on a criterion, newest first (AI-3). Reviews are never edited, only added. */
export function ReviewHistory({ reviews }: { reviews: LiveReview[] }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.accreditation.verdict
  const live = dict.accreditation.live
  const roles = dict.shell.roles as Record<string, string>

  return (
    <section aria-labelledby="review-history-heading" className="space-y-3">
      <h2 id="review-history-heading" className="font-medium">
        {live.history}
      </h2>
      {reviews.length === 0 ? (
        <p className="text-sm text-muted-foreground">{live.noHistory}</p>
      ) : (
        <ol className="divide-y divide-border rounded-lg border border-border bg-card">
          {reviews.map((review) => (
            <li key={review.id} className="space-y-1 p-3 text-sm">
              <p>
                {format(live.historyEntry, {
                  decision: copy.decisions[review.decision],
                  reviewer: review.reviewer,
                  role: roles[review.reviewerRole as RoleId] ?? review.reviewerRole,
                  date: formatDate(review.at.slice(0, 10), locale),
                })}
                {' · '}
                <span className="font-medium">{dict.common.statuses[review.finalStatus]}</span>
              </p>
              {review.aiStatus && (
                <p className="text-xs text-muted-foreground">
                  {format(live.aiWas, { status: dict.common.statuses[review.aiStatus] })}
                </p>
              )}
              {review.note && <p className="text-muted-foreground">{review.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
