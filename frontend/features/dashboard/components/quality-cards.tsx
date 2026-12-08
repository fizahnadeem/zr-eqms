'use client'

import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { StatusBadge } from '@/components/shared/status-badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { CorrectiveAction, FindingSummary } from '@/features/audits/types'
import { FINDING_STATUS_TONE } from '@/features/audits/utils'
import { useSession } from '@/features/auth/session-context'
import type { MeetingAction } from '@/features/governance/types'
import { usePlan } from '@/features/auth/use-plan'
import { KpiStatusBadge } from '@/features/kpis/components/kpi-status-badge'
import type { Kpi } from '@/features/kpis/types'
import { useKpis } from '@/features/kpis/use-kpis'
import { formatKpiValue } from '@/features/kpis/utils'
import { apiRequest } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { interpolate } from '@/lib/i18n/dictionaries'
import { useI18n } from '@/lib/i18n/i18n-context'

interface Loop {
  findings: FindingSummary[]
  actions: CorrectiveAction[]
  /** Overdue governance meeting actions (GOV-1), shown with the overdue corrective actions. */
  meetingActions: MeetingAction[]
}

/**
 * The signed-in part of the dashboard (KPI-1 "a dashboard per role", AUD-1, GOV-1): the KPIs the user's role owns
 * (QA Director and University Admin see all), the findings still open, and the overdue actions, corrective and from
 * committee meetings. Each part follows the plan. Signed out it shows `fallback`.
 */
export function QualityCards({ fallback }: { fallback: ReactNode }) {
  const session = useSession()
  const { has, hasGovernance } = usePlan()
  const quality = has('quality')
  if (!session || (!quality && !hasGovernance)) return fallback
  return <LiveQualityCards quality={quality} governance={hasGovernance} />
}

function LiveQualityCards({ quality, governance }: { quality: boolean; governance: boolean }) {
  const [loop, setLoop] = useState<Loop | 'error' | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([
      quality ? apiRequest<FindingSummary[]>('/findings') : Promise.resolve([]),
      quality ? apiRequest<CorrectiveAction[]>('/actions') : Promise.resolve([]),
      governance ? apiRequest<MeetingAction[]>('/governance/actions?overdue=true') : Promise.resolve([]),
    ])
      .then(([findings, actions, meetingActions]) => active && setLoop({ findings, actions, meetingActions }))
      .catch(() => active && setLoop('error'))
    return () => {
      active = false
    }
  }, [quality, governance])

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {quality && <LiveKpis />}
      {loop === 'error' ? <ErrorState onRetry={() => setLoop(null)} /> : <OpenLoopCard data={loop} quality={quality} />}
    </div>
  )
}

function LiveKpis() {
  const kpis = useKpis(true)
  if (kpis.state === 'error') return <ErrorState onRetry={() => void kpis.reload()} />
  return <MyKpisCard kpis={kpis.state === 'ready' ? kpis.kpis : null} />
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

function OpenLoopCard({ data, quality }: { data: Loop | null; quality: boolean }) {
  const { dict, locale } = useI18n()
  const copy = dict.dashboard.openLoop
  const open = data?.findings.filter((finding) => finding.status !== 'closed') ?? []
  const overdue = data?.actions.filter((action) => action.overdue) ?? []
  const meetingOverdue = data?.meetingActions ?? []
  return (
    <Card data-testid="open-loop">
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{interpolate(copy.summary, { findings: open.length, overdue: overdue.length + meetingOverdue.length })}</CardDescription>
      </CardHeader>
      <CardContent>
        {data === null ? (
          <Loading />
        ) : !quality ? null : open.length === 0 ? (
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
        {overdue.length + meetingOverdue.length > 0 && (
          <div className="mt-4" data-testid="overdue-actions">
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
              {meetingOverdue.slice(0, 5).map((action) => (
                <li key={action.id} className="text-sm">
                  <Link href="/governance?tab=minutes" className="hover:underline">
                    {interpolate(copy.meetingOverdueLine, {
                      committee: action.committeeName,
                      title: action.description,
                      owner: action.ownerName,
                      date: formatDate(action.dueOn, locale),
                    })}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-4">
          {quality && (
            <Link href="/audits" className="text-sm font-medium text-brand underline-offset-4 hover:underline">
              {copy.open}
            </Link>
          )}
          {meetingOverdue.length > 0 && (
            <Link href="/governance?tab=minutes" className="text-sm font-medium text-brand underline-offset-4 hover:underline">
              {copy.openGovernance}
            </Link>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
