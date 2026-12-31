'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CriterionStatusBadge } from '@/features/accreditation/components/criterion-status-badge'
import { ReviewHistory } from '@/features/accreditation/components/review-history'
import { VerdictReviewForm } from '@/features/accreditation/components/verdict-review-form'
import { VerdictSuggestionPanel } from '@/features/accreditation/components/verdict-suggestion-panel'
import { toChecked } from '@/features/accreditation/live-utils'
import type { CriterionStatus, ReviewDecision } from '@/features/accreditation/types'
import { useLiveCriterion } from '@/features/accreditation/use-live-criterion'
import { ApiError } from '@/lib/api/browser-client'
import { usePlan } from '@/features/auth/use-plan'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

/** AI-2 and AI-3 on live records: the stored verdict with its verified quote, the decision form and history. */
export function LiveCriterionReview({ criterionId }: { criterionId: string }) {
  const { dict, format } = useI18n()
  const copy = dict.accreditation.verdict
  const live = dict.accreditation.live
  const { canReview } = usePermissions()
  const { has } = usePlan()
  const { detail, state, reload, evaluating, evaluate, review } = useLiveCriterion(criterionId)

  if (state === 'notFound') return <EmptyState title={live.notFound} />
  if (state === 'error') return <ErrorState onRetry={() => void reload()} />
  if (!detail) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }

  const { criterion, framework, verdict, evaluation } = detail
  const checked = verdict ? toChecked(criterion.code, verdict) : null

  async function submit(decision: ReviewDecision, finalStatus: CriterionStatus, note: string) {
    try {
      await review(decision, finalStatus, note)
    } catch (error) {
      const code = error instanceof ApiError ? error.code : ''
      if (code === 'verdict_outdated') void reload()
      return code === 'verdict_outdated' ? live.outdated : code === 'no_verdict' ? live.noVerdict : live.saveFailed
    }
  }

  async function startEvaluation() {
    try {
      await evaluate()
    } catch {
      toast.error(live.evaluateFailed)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title={`${criterion.code} · ${criterion.title}`} description={`${framework.name} ${framework.version} · ${criterion.standard}`} />
      <Link
        href={`/accreditation/${framework.id}`}
        className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
        {format(copy.back, { framework: `${framework.name} ${framework.version}` })}
      </Link>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <div className="space-y-3">
          {checked && verdict ? (
            <>
              <VerdictSuggestionPanel checked={checked} />
              <p className="text-xs text-muted-foreground">
                {format(live.modelInfo, { passages: verdict.passages, model: verdict.model })}
              </p>
              {verdict.flags?.includes('instruction_like') && (
                <p role="status" className="rounded-md border border-border bg-muted/40 p-2 text-sm">{live.instructionLike}</p>
              )}
              {(verdict.chunksPending ?? 0) > 0 && (
                <p role="status" className="rounded-md border border-border bg-muted/40 p-2 text-sm">
                  {format(live.pendingChunks, {
                    pending: verdict.chunksPending ?? 0,
                    total: (verdict.chunksPending ?? 0) + (verdict.chunksEmbedded ?? 0),
                  })}
                </p>
              )}
            </>
          ) : (
            <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">{live.manualOnly}</p>
          )}
          {criterion.newEvidence && !evaluating && <p className="rounded-md border border-border bg-muted/40 p-2 text-sm">{live.newEvidenceNotice}</p>}
          <div className="flex flex-wrap items-center gap-3" aria-live="polite">
            {evaluation.status === 'queued' && <p className="text-sm text-muted-foreground">{live.queued}</p>}
            {evaluation.status === 'running' && <p className="text-sm text-muted-foreground">{live.running}</p>}
            {evaluation.status === 'failed' && (
              <p role="alert" className="text-sm text-destructive">
                {format(live.failed, { code: evaluation.errorCode ?? '' })}
              </p>
            )}
            {canReview && !has('ai') && <p className="text-xs text-muted-foreground">{dict.plan.aiNotInPlan}</p>}
            {canReview && has('ai') && (
              <Button variant="outline" size="sm" disabled={evaluating} onClick={() => void startEvaluation()}>
                {verdict ? live.evaluateAgain : live.evaluate}
              </Button>
            )}
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{copy.decisionTitle}</CardTitle>
            <CardDescription>{copy.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{copy.currentStatus}</span>
              <CriterionStatusBadge status={criterion.status} />
              {detail.reviews.length === 0 && <span className="text-xs text-muted-foreground">{live.notReviewed}</span>}
            </div>
            {criterion.awaitingReview && <p className="text-sm text-brand">{copy.pending}</p>}
            <VerdictReviewForm
              key={`${verdict?.id ?? 'none'}-${detail.reviews[0]?.id ?? 'new'}`}
              criterionId={criterion.code}
              suggestedStatus={checked?.status ?? criterion.status}
              currentStatus={criterion.status}
              decisions={verdict ? undefined : ['changed']}
              onSubmit={submit}
            />
          </CardContent>
        </Card>
      </div>
      <ReviewHistory reviews={detail.reviews} />
    </div>
  )
}
