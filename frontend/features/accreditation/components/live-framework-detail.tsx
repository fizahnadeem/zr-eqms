'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PageHeader } from '@/components/shared/page-header'
import { ProgressBar } from '@/components/shared/progress-bar'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { LiveStandardsTree } from '@/features/accreditation/components/live-standards-tree'
import { MockReview } from '@/features/accreditation/components/mock-review'
import { SelfStudyEditor } from '@/features/accreditation/components/self-study-editor'
import { toCriterion } from '@/features/accreditation/live-utils'
import { useLiveFramework } from '@/features/accreditation/use-live-framework'
import { readinessScore } from '@/features/accreditation/utils'
import { formatDate } from '@/lib/format'
import { usePlan } from '@/features/auth/use-plan'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

/** An imported framework from the live records: readiness from human reviews, AI evaluation on request (AI-2). */
export function LiveFrameworkDetail({ frameworkId }: { frameworkId: string }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.accreditation
  const live = copy.live
  const { canReview } = usePermissions()
  const { has } = usePlan()
  const { framework, state, reload, evaluating, evaluateAll } = useLiveFramework(frameworkId)
  const [starting, setStarting] = useState(false)

  if (state === 'notFound') return <EmptyState title={live.notFound} />
  if (state === 'error') return <ErrorState onRetry={() => void reload()} />
  if (!framework) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }

  const criteria = framework.criteria.map(toCriterion)
  const readiness = readinessScore(criteria)
  const reviewed = framework.criteria.filter((criterion) => criterion.status !== 'unclear').length
  const waiting = framework.criteria.filter((criterion) => criterion.awaitingReview).length

  async function startEvaluation() {
    setStarting(true)
    try {
      const result = await evaluateAll()
      if (result.queued > 0) toast.success(format(live.evaluateQueued, { count: result.queued }))
      else toast.info(live.evaluateNone)
    } catch {
      toast.error(live.evaluateFailed)
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${framework.name} ${framework.version}`}
        description={`${format(copy.frameworks.body, { body: framework.body })} · ${format(copy.frameworks.version, {
          version: framework.version,
          date: formatDate(framework.importedOn, locale),
        })}`}
      />
      <ReadOnlyNotice message={live.notice} />
      <Card>
        <CardContent className="flex flex-wrap items-end justify-between gap-4 pt-6">
          <div className="min-w-60 flex-1 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span>{copy.imported.readiness}</span>
              <span className="tabular-nums">{readiness}%</span>
            </div>
            <ProgressBar value={readiness} label={`${framework.name}: ${copy.imported.readiness}`} />
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {format(live.reviewedCount, { reviewed, total: framework.criteria.length, waiting })}
            </p>
            <p className="text-xs text-muted-foreground">{live.readinessNote}</p>
          </div>
          {canReview && has('ai') && (
            <Button onClick={() => void startEvaluation()} disabled={starting || evaluating}>
              {evaluating ? live.evaluatingAll : live.evaluateAll}
            </Button>
          )}
          {canReview && !has('ai') && <p className="max-w-60 text-xs text-muted-foreground">{dict.plan.aiNotInPlan}</p>}
        </CardContent>
      </Card>
      <Tabs defaultValue="standards">
        <TabsList variant="line" className="flex-wrap">
          <TabsTrigger value="standards">{copy.detail.tabs.standards}</TabsTrigger>
          <TabsTrigger value="selfStudy">{copy.detail.tabs.selfStudy}</TabsTrigger>
          <TabsTrigger value="review">{copy.detail.tabs.review}</TabsTrigger>
        </TabsList>
        <TabsContent value="standards" className="pt-6">
          <LiveStandardsTree frameworkId={framework.id} criteria={framework.criteria} />
        </TabsContent>
        <TabsContent value="selfStudy" className="pt-6">
          <SelfStudyEditor frameworkId={framework.id} criteria={framework.criteria} />
        </TabsContent>
        <TabsContent value="review" className="pt-6">
          <MockReview frameworkId={frameworkId} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
