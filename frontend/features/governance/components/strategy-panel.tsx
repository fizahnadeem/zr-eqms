'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { NativeSelect } from '@/components/shared/native-select'
import { ProgressBar } from '@/components/shared/progress-bar'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { GOAL_STATUS_TONE, goalProgress, type StrategicGoal } from '@/features/governance/strategy'
import { useStrategy } from '@/features/governance/use-strategy'
import type { Kpi, KpiUnit } from '@/features/kpis/types'
import { formatKpiValue } from '@/features/kpis/utils'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { GoalFormDialog } from './goal-form-dialog'

/** Strategy (GOV-1, phase 11): strategic goals with owners and periods, each measured by linked KPIs. */
export function StrategyPanel() {
  const { dict } = useI18n()
  const copy = dict.governance.strategy
  const { canEdit } = usePermissions()
  const data = useStrategy()
  const [editing, setEditing] = useState<StrategicGoal | 'new' | null>(null)

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'loading') return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
        {canEdit && <Button type="button" onClick={() => setEditing('new')}>{copy.add}</Button>}
      </div>
      {data.goals.length === 0 ? (
        <EmptyState title={copy.empty} description={canEdit ? copy.emptyHint : undefined} />
      ) : (
        <ul className="space-y-3">
          {data.goals.map((goal) => (
            <GoalCard key={goal.id} goal={goal} kpis={data.kpis} canEdit={canEdit} onEdit={() => setEditing(goal)} onLink={data.link} onUnlink={data.unlink} />
          ))}
        </ul>
      )}
      {editing && (
        <GoalFormDialog goal={editing === 'new' ? null : editing} onAdd={data.add} onUpdate={data.update} onStale={data.reload} onOpenChange={(open) => !open && setEditing(null)} />
      )}
    </div>
  )
}

function GoalCard({
  goal,
  kpis,
  canEdit,
  onEdit,
  onLink,
  onUnlink,
}: {
  goal: StrategicGoal
  kpis: Kpi[]
  canEdit: boolean
  onEdit: () => void
  onLink: (id: string, kpiId: string) => Promise<StrategicGoal>
  onUnlink: (id: string, kpiId: string) => Promise<StrategicGoal>
}) {
  const { dict, format, locale } = useI18n()
  const copy = dict.governance.strategy
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const progress = goalProgress(goal)
  const linkable = kpis.filter((kpi) => !goal.kpis.some((linked) => linked.id === kpi.id))
  const value = (n: number, unit: string) => formatKpiValue(n, unit as KpiUnit, locale)

  async function run(action: () => Promise<StrategicGoal>, message: string) {
    setBusy(true)
    try {
      await action()
      toast.success(message)
      setChoice('')
    } catch {
      toast.error(copy.form.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className={`space-y-3 rounded-lg border border-border bg-card p-4 ${goal.status === 'active' ? '' : 'opacity-80'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="font-mono text-xs text-muted-foreground">{goal.code}</p>
          <p className="font-medium">{goal.title}</p>
        </div>
        <StatusBadge tone={GOAL_STATUS_TONE[goal.status]}>{copy.status[goal.status]}</StatusBadge>
      </div>
      {goal.description && <p className="text-sm leading-relaxed whitespace-pre-line">{goal.description}</p>}
      <p className="text-xs text-muted-foreground">
        {format(copy.owner, { name: goal.ownerName })}
        {goal.startsOn && goal.endsOn && <> · {format(copy.period, { start: formatDate(goal.startsOn, locale), end: formatDate(goal.endsOn, locale) })}</>}
      </p>
      {progress === null ? (
        <p className="text-sm text-muted-foreground">{copy.notMeasured}</p>
      ) : (
        <div className="space-y-1">
          <ProgressBar value={progress} label={format(copy.progressLabel, { code: goal.code })} />
          <p className="text-sm">{format(copy.progress, { onTarget: goal.onTarget, measured: goal.measured })}</p>
        </div>
      )}
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">{copy.kpis}</p>
        {goal.kpis.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noKpis}</p>
        ) : (
          <ul className="space-y-1.5">
            {goal.kpis.map((kpi) => (
              <li key={kpi.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0">
                  <span className="font-mono text-xs">{kpi.code}</span> {kpi.name}
                </span>
                <span className="text-xs text-muted-foreground">
                  {kpi.latest === null
                    ? format(copy.noValue, { target: value(kpi.target, kpi.unit) })
                    : format(copy.latest, { value: value(kpi.latest, kpi.unit), period: `\u2066${kpi.latestPeriod ?? ''}\u2069`, target: value(kpi.target, kpi.unit) })}
                </span>
                {kpi.onTarget !== null && <StatusBadge tone={kpi.onTarget ? 'success' : 'warning'}>{kpi.onTarget ? copy.onTarget : copy.offTarget}</StatusBadge>}
                {kpi.retired && <StatusBadge tone="neutral">{copy.retired}</StatusBadge>}
                {canEdit && (
                  <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => onUnlink(goal.id, kpi.id), format(copy.unlinked, { code: kpi.code }))}>
                    {format(copy.unlink, { code: kpi.code })}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          {linkable.length > 0 && (
            <>
              <NativeSelect aria-label={copy.linkKpi} className="w-auto max-w-full sm:max-w-xs" value={choice} onChange={(event) => setChoice(event.target.value)}>
                <option value="">{copy.chooseKpi}</option>
                {linkable.map((kpi) => (
                  <option key={kpi.id} value={kpi.id}>{kpi.code} · {kpi.name}</option>
                ))}
              </NativeSelect>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!choice || busy}
                onClick={() => {
                  const code = linkable.find((kpi) => kpi.id === choice)?.code ?? ''
                  void run(() => onLink(goal.id, choice), format(copy.linked, { code }))
                }}
              >
                {copy.link}
              </Button>
            </>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={onEdit} aria-label={format(copy.edit, { code: goal.code })}>
            {dict.common.edit}
          </Button>
        </div>
      )}
    </li>
  )
}
