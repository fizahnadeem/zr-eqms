'use client'

import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { Kpi, KpiCategory } from '@/features/kpis/types'
import { formatKpiValue } from '@/features/kpis/utils'
import { useI18n } from '@/lib/i18n/i18n-context'
import { KpiStatusBadge } from './kpi-status-badge'

type CategoryFilter = 'all' | KpiCategory
const CATEGORY_FILTERS: CategoryFilter[] = ['all', 'teaching', 'research', 'students', 'governance']

export function KpiLibrary({
  kpis,
  onOpen,
  onEdit,
  onSetRetired,
}: {
  kpis: Kpi[]
  onOpen: (id: string) => void
  /** Phase 11, Administer right: edit, retire and restore. */
  onEdit?: (kpi: Kpi) => void
  onSetRetired?: (kpi: Kpi, retired: boolean) => void
}) {
  const { dict, format, locale } = useI18n()
  const copy = dict.kpis
  const [category, setCategory] = useState<CategoryFilter>('all')
  const visible = category === 'all' ? kpis : kpis.filter((kpi) => kpi.category === category)

  return (
    <div className="space-y-4">
      <div role="group" aria-label={copy.categoryLabel} className="flex flex-wrap gap-2">
        {CATEGORY_FILTERS.map((filter) => (
          <Button key={filter} type="button" variant={filter === category ? 'default' : 'outline'} aria-pressed={filter === category} onClick={() => setCategory(filter)}>
            {copy.categories[filter]}
          </Button>
        ))}
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.noKpis}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {visible.map((kpi) => (
            <li key={kpi.id} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-medium text-balance">{kpi.name}</h3>
                  <p className="text-xs text-muted-foreground">{`${kpi.code} · ${copy.categories[kpi.category]}`}</p>
                </div>
                {kpi.retiredAt ? <Badge variant="outline">{copy.manage.retired}</Badge> : <KpiStatusBadge onTarget={kpi.onTarget} />}
              </div>
              <dl className="grid grid-cols-3 gap-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">{copy.columns.latest}</dt>
                  <dd className="font-semibold tabular-nums">{kpi.latest === null ? '—' : formatKpiValue(kpi.latest, kpi.unit, locale)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{copy.columns.target}</dt>
                  <dd className="tabular-nums">{`${kpi.direction === 'higher' ? '≥' : '≤'} ${formatKpiValue(kpi.target, kpi.unit, locale)}`}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{copy.frequencyLabel}</dt>
                  <dd>{copy.frequency[kpi.frequency]}</dd>
                </div>
              </dl>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="text-muted-foreground">
                  {copy.owner}: {dict.shell.roles[kpi.ownerRole]}
                  {kpi.openFindings > 0 && <span className="ms-2">· {format(copy.openFindings, { count: kpi.openFindings })}</span>}
                </p>
                <div className="flex flex-wrap gap-1">
                  {onEdit && !kpi.retiredAt && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => onEdit(kpi)} aria-label={format(copy.manage.editFor, { name: kpi.name })}>
                      {copy.manage.edit}
                    </Button>
                  )}
                  {onSetRetired && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onSetRetired(kpi, !kpi.retiredAt)}
                      aria-label={format(kpi.retiredAt ? copy.manage.restoreFor : copy.manage.retireFor, { name: kpi.name })}
                    >
                      {kpi.retiredAt ? copy.manage.restore : copy.manage.retire}
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={() => onOpen(kpi.id)} aria-label={format(copy.openTrendFor, { name: kpi.name })}>
                    {copy.openTrend}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
