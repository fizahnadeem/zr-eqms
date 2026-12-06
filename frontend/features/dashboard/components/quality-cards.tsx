'use client'

import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { StatusBadge } from '@/components/shared/status-badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { CorrectiveAction, FindingSummary } from '@/features/audits/types'
import { FINDING_STATUS_TONE } from '@/features/audits/utils'
import { useSession } from '@/features/auth/session-context'
import { usePlan } from '@/features/auth/use-plan'
import { KpiStatusBadge } from '@/features/kpis/components/kpi-status-badge'
import type { Kpi } from '@/features/kpis/types'
import { useKpis } from '@/features/kpis/use-kpis'
import { formatKpiValue } from '@/features/kpis/utils'
import { apiRequest } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { interpolate } from '@/lib/i18n/dictionaries'
import { useI18n } from '@/lib/i18n/i18n-context'

/**
 * The signed-in part of the dashboard (KPI-1 "a dashboard per role", AUD-1): the KPIs the user's role owns (QA
 * Director and University Admin see all) and the findings and actions still open. Signed out it shows `fallback`.
 */
export function QualityCards({ fallback }: { fallback: ReactNode }) {
  const session = useSession()
  const { has } = usePlan()
  // KPIs, findings and actions come with plans that include quality operations (phase 10).
  if (!session || !has('quality')) return fallback
  return <LiveQualityCards />
}

function LiveQualityCards() {
  const kpis = useKpis(true)
  const [loop, setLoop] = useState<{ findings: FindingSummary[]; actions: CorrectiveAction[] } | 'error' | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([apiRequest<FindingSummary[]>('/findings'), apiRequest<CorrectiveAction[]>('/actions')])
      .then(([findings, actions]) => active && setLoop({ findings, actions }))
      .catch(() => active && setLoop('error'))
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {kpis.state === 'error' ? <ErrorState onRetry={() => void kpis.reload()} /> : <MyKpisCard kpis={kpis.state === 'ready' ? kpis.kpis : null} />}
      {loop === 'error' ? <ErrorState onRetry={() => setLoop(null)} /> : <OpenLoopCard data={loop} />}
    </div>
  )
}

function Loading() {
  const { dict } = useI18n()
  return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>
}

function MyKpisCard({ kpis }: { kpis: Kpi[] | null }) {
  const { dict, locale } = useI18n()
  const copy = dict.dashboard.myKpis
  return (
    <Card data-testid="my-kpis">
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent>
        {kpis === null ? (
          <Loading />
        ) : kpis.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <ul className="divide-y divide-border">
            {kpis.map((kpi) => (
              <li key={kpi.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{kpi.name}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {interpolate(copy.line, {
                      latest: kpi.latest === null ? '—' : formatKpiValue(kpi.latest, kpi.unit, locale),
                      target: formatKpiValue(kpi.target, kpi.unit, locale),
                    })}
                  </p>
                </div>
                <KpiStatusBadge onTarget={kpi.onTarget} />
              </li>
            ))}
          </ul>
        )}
        <Link href="/kpis" className="mt-3 inline-block text-sm font-medium text-brand underline-offset-4 hover:underline">
          {copy.open}
        </Link>
      </CardContent>
    </Card>
  )
}

function OpenLoopCard({ data }: { data: { findings: FindingSummary[]; actions: CorrectiveAction[] } | null }) {
  const { dict, locale } = useI18n()
  const copy = dict.dashboard.openLoop
  const open = data?.findings.filter((finding) => finding.status !== 'closed') ?? []
  const overdue = data?.actions.filter((action) => action.overdue) ?? []
  return (
    <Card data-testid="open-loop">
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{interpolate(copy.summary, { findings: open.length, overdue: overdue.length })}</CardDescription>
      </CardHeader>
      <CardContent>
        {data === null ? (
          <Loading />
        ) : open.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <ul className="divide-y divide-border">
            {open.slice(0, 6).map((finding) => (
              <li key={finding.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <Link href={`/audits?finding=${finding.id}`} className="min-w-0 text-sm hover:underline">
                  <span className="font-medium tabular-nums">{finding.code}</span> {finding.statement}
                </Link>
                <StatusBadge tone={FINDING_STATUS_TONE[finding.status]}>{dict.audits.findingStatus[finding.status]}</StatusBadge>
              </li>
            ))}
          </ul>
        )}
        {overdue.length > 0 && (
          <div className="mt-4">
            <p className="text-sm font-medium">{copy.overdueTitle}</p>
            <ul className="mt-1 space-y-1">
              {overdue.slice(0, 5).map((action) => (
                <li key={action.id} className="text-sm">
                  <Link href={`/audits?finding=${action.findingId}`} className="hover:underline">
                    {interpolate(copy.overdueLine, {
                      code: action.findingCode,
                      title: action.title,
                      owner: action.ownerName,
                      date: formatDate(action.dueOn, locale),
                    })}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Link href="/audits" className="mt-3 inline-block text-sm font-medium text-brand underline-offset-4 hover:underline">
          {copy.open}
        </Link>
      </CardContent>
    </Card>
  )
}
