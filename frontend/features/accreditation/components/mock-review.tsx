'use client'

import { useState } from 'react'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { buildReviewFindings, countBySeverity } from '@/features/accreditation/review'
import type { Criterion, ReviewFinding } from '@/features/accreditation/types'
import { useI18n } from '@/lib/i18n/i18n-context'

type Tone = React.ComponentProps<typeof StatusBadge>['tone']

const SEVERITY_TONE: Record<ReviewFinding['severity'], Tone> = {
  major: 'danger',
  minor: 'warning',
  observation: 'neutral',
}

const REVIEW_DELAY_MS = 600

export function MockReview({ criteria }: { criteria: Criterion[] }) {
  const { dict } = useI18n()
  const copy = dict.accreditation.review
  const [findings, setFindings] = useState<ReviewFinding[] | null>(null)
  const [running, setRunning] = useState(false)

  function runReview() {
    setRunning(true)
    window.setTimeout(() => {
      setFindings(buildReviewFindings(criteria))
      setRunning(false)
    }, REVIEW_DELAY_MS)
  }

  const counts = findings ? countBySeverity(findings) : null
  const isReady = counts !== null && counts.major === 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <h3 className="font-medium">{copy.title}</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
        </div>
        <Button type="button" onClick={runReview} disabled={running} aria-busy={running}>
          {running ? copy.running : copy.run}
        </Button>
      </div>

      {counts && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">
            {copy.summary
              .replace('{major}', String(counts.major))
              .replace('{minor}', String(counts.minor))
              .replace('{observation}', String(counts.observation))}
          </p>
          <StatusBadge tone={isReady ? 'success' : 'danger'}>{isReady ? copy.ready : copy.notReady}</StatusBadge>
        </div>
      )}

      {!findings ? (
        <p className="text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <section aria-label={copy.findings} className="space-y-3">
          <h4 className="text-sm font-medium">{copy.findings}</h4>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {findings.map((finding) => (
              <li key={finding.id} className="flex flex-wrap items-start gap-3 p-4">
                <StatusBadge tone={SEVERITY_TONE[finding.severity]}>{copy.severity[finding.severity]}</StatusBadge>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-mono text-xs text-muted-foreground">{finding.criterionId}</p>
                  <p className="text-sm leading-relaxed">{finding.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
