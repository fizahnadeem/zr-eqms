'use client'

import Link from 'next/link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/shared/empty-state'
import { StatusBadge } from '@/components/shared/status-badge'
import { CriterionStatusBadge } from '@/features/accreditation/components/criterion-status-badge'
import type { Framework } from '@/features/accreditation/types'
import { applyReviews } from '@/features/accreditation/utils'
import { expiryStateOf } from '@/features/evidence/utils'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { completeAction } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'
import type { OverdueAction } from '../types'

interface AttentionListProps {
  frameworks: Framework[]
  overdueActions: OverdueAction[]
}

export function AttentionList({ frameworks, overdueActions }: AttentionListProps) {
  const { dict, format, locale } = useI18n()
  const evidence = useEqmsStore((state) => state.evidence)
  const completedActions = useEqmsStore((state) => state.completedActions)
  const reviews = useEqmsStore((state) => state.reviews)
  const { canEdit } = usePermissions()

  const gaps = frameworks
    .flatMap((framework) =>
      applyReviews(framework.criteria, reviews)
        .filter((criterion) => criterion.gap && criterion.status !== 'met')
        .map((criterion) => ({ frameworkId: framework.id, criterion })),
    )
    .slice(0, 4)
  const expiring = evidence.filter((item) => {
    const state = expiryStateOf(item)
    return state === 'expiring' || state === 'expired'
  })
  const openActions = overdueActions.filter((action) => !completedActions.includes(action.id))
  const nothingToDo = gaps.length === 0 && expiring.length === 0 && openActions.length === 0

  function markDone(action: OverdueAction) {
    completeAction(action.id, action.title)
    toast.success(dict.common.saved)
  }

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{dict.dashboard.attention.title}</CardTitle>
        <CardDescription>{dict.dashboard.attention.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {nothingToDo && <EmptyState title={dict.dashboard.attention.noItems} />}

        {gaps.length > 0 && (
          <section aria-labelledby="attention-gaps" className="space-y-2">
            <h3 id="attention-gaps" className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
              {dict.dashboard.attention.evidenceGaps}
            </h3>
            <ul className="divide-y divide-border">
              {gaps.map(({ frameworkId, criterion }) => (
                <li key={criterion.id} className="space-y-1 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/accreditation/${frameworkId}/${criterion.id}`}
                      className="rounded-sm font-mono text-xs underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {criterion.id}
                    </Link>
                    <CriterionStatusBadge status={criterion.status} />
                  </div>
                  <p className="text-sm leading-relaxed text-muted-foreground">{criterion.gap}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {expiring.length > 0 && (
          <section aria-labelledby="attention-expiring" className="space-y-2">
            <h3 id="attention-expiring" className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
              {dict.dashboard.attention.expiringDocs}
            </h3>
            <ul className="divide-y divide-border">
              {expiring.map((item) => {
                const state = expiryStateOf(item) === 'expired' ? 'expired' : 'expiring'
                return (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <Link href={`/evidence?id=${item.id}`} className="text-sm font-medium hover:underline">
                        <span className="font-mono text-xs">{item.id}</span> {item.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {format(dict.dashboard.attention.expiresOn, {
                          date: item.expiresOn ? formatDate(item.expiresOn, locale) : '',
                        })}
                      </p>
                    </div>
                    <StatusBadge tone={state === 'expired' ? 'danger' : 'warning'}>
                      {dict.common.statuses[state]}
                    </StatusBadge>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {openActions.length > 0 && (
          <section aria-labelledby="attention-actions" className="space-y-2">
            <h3 id="attention-actions" className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
              {dict.dashboard.attention.overdueActions}
            </h3>
            <ul className="divide-y divide-border">
              {openActions.map((action) => (
                <li key={action.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium">{action.title}</p>
                    <p className="text-xs text-muted-foreground">{action.owner}</p>
                  </div>
                  {canEdit && (
                    <Button variant="outline" size="sm" onClick={() => markDone(action)}>
                      {dict.common.markDone}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </CardContent>
    </Card>
  )
}
