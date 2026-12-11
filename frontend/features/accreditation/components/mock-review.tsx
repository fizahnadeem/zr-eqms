'use client'

import Link from 'next/link'
import { useState } from 'react'
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { questionText } from '@/features/accreditation/review'
import type { MockReviewResult, ReviewSeverity } from '@/features/accreditation/types'
import { apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const SEVERITY_TONE: Record<ReviewSeverity, StatusTone> = {
  major: 'danger',
  minor: 'warning',
  observation: 'neutral',
}

/** Mock reviewer (ACC-4, phase 11): the API asks a reviewer's questions from the framework's actual weaknesses. */
export function MockReview({ frameworkId }: { frameworkId: string }) {
  const { dict, format } = useI18n()
  const copy = dict.accreditation.review
  const [result, setResult] = useState<MockReviewResult | null>(null)
  const [running, setRunning] = useState(false)
  const [failed, setFailed] = useState(false)

  async function runReview() {
    setRunning(true)
    setFailed(false)
    try {
      setResult(await apiRequest<MockReviewResult>(`/frameworks/${frameworkId}/mock-review`))
    } catch {
      setFailed(true)
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <h3 className="font-medium">{copy.title}</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
        </div>
        <Button type="button" onClick={() => void runReview()} disabled={running} aria-busy={running}>
          {running ? copy.running : result ? copy.again : copy.run}
        </Button>
      </div>

      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {copy.failed}
        </p>
      )}

      {result && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">
            {format(copy.summary, { major: result.major, minor: result.minor, observation: result.observation })}
            <span className="text-muted-foreground"> · {format(copy.criteriaChecked, { count: result.criteria })}</span>
          </p>
          <StatusBadge tone={result.ready ? 'success' : 'danger'}>{result.ready ? copy.ready : copy.notReady}</StatusBadge>
        </div>
      )}

      {!result ? (
        !failed && <p className="text-sm text-muted-foreground">{copy.none}</p>
      ) : result.findings.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.allClear}</p>
      ) : (
        <section aria-label={copy.findings} className="space-y-3">
          <h4 className="text-sm font-medium">{copy.findings}</h4>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {result.findings.map((finding) => (
              <li key={finding.criterionId} className="space-y-2 p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <StatusBadge tone={SEVERITY_TONE[finding.severity]}>{copy.severity[finding.severity]}</StatusBadge>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/accreditation/${frameworkId}/${finding.criterionId}`}
                      className="text-sm font-medium underline-offset-4 hover:underline"
                      aria-label={format(copy.openCriterion, { code: finding.code })}
                    >
                      <span className="font-mono text-xs text-muted-foreground">{finding.code}</span> {finding.title}
                    </Link>
                  </div>
                </div>
                <ul className="space-y-1.5 ps-1">
                  {finding.questions.map((question) => (
                    <li key={question.rule} className="flex items-start gap-2 text-sm leading-relaxed">
                      <span
                        aria-hidden="true"
                        className={`mt-2 size-1.5 shrink-0 rounded-full ${
                          question.severity === 'major' ? 'bg-destructive' : question.severity === 'minor' ? 'bg-warning' : 'bg-muted-foreground'
                        }`}
                      />
                      <span>
                        <span className="sr-only">{copy.severity[question.severity]}: </span>
                        {questionText(copy, question)}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
