'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { KpiBarChart } from '@/features/kpis/components/kpi-bar-chart'
import type { Kpi } from '@/features/kpis/types'
import { formatKpiValue, getGapToTarget, latestValue, previousValue } from '@/features/kpis/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function KpiTrends({ kpis }: { kpis: Kpi[] }) {
  const { dict, locale } = useI18n()
  const lang = locale === 'ar' ? 'ar' : 'en'
  const [selectedId, setSelectedId] = useState(kpis[0]?.id)
  const kpi = kpis.find((item) => item.id === selectedId) ?? kpis[0]

  if (!kpi) return <p className="text-sm text-muted-foreground">{dict.kpis.noKpis}</p>

  const previous = previousValue(kpi)
  const gap = getGapToTarget(kpi)
  const items = kpi.trend.map((point) => ({
    key: point.period,
    label: point.period,
    value: point.value,
    display: formatKpiValue(point.value, kpi.unit, lang),
  }))
  const chartMax = Math.max(kpi.target, ...kpi.trend.map((point) => point.value))

  return (
    <div className="space-y-6">
      <div role="group" aria-label={dict.kpis.selectKpi} className="flex flex-wrap gap-2">
        {kpis.map((item) => {
          const active = item.id === kpi.id
          return (
            <Button
              key={item.id}
              type="button"
              variant={active ? 'default' : 'outline'}
              aria-pressed={active}
              onClick={() => setSelectedId(item.id)}
            >
              {item.name[lang]}
            </Button>
          )
        })}
      </div>

      <dl className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-card p-4 text-sm text-card-foreground md:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">{dict.kpis.columns.latest}</dt>
          <dd className="text-lg font-semibold tabular-nums">{formatKpiValue(latestValue(kpi), kpi.unit, lang)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{dict.kpis.previous}</dt>
          <dd className="text-lg tabular-nums">
            {previous === undefined ? '-' : formatKpiValue(previous, kpi.unit, lang)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{dict.kpis.columns.target}</dt>
          <dd className="text-lg tabular-nums">{formatKpiValue(kpi.target, kpi.unit, lang)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{dict.kpis.columns.gap}</dt>
          <dd className="text-lg tabular-nums">
            {gap > 0 ? '+' : ''}
            {formatKpiValue(gap, kpi.unit, lang)}
          </dd>
        </div>
      </dl>

      <section aria-labelledby="kpi-trend-title" className="space-y-2">
        <h3 id="kpi-trend-title" className="text-base font-medium">
          {dict.kpis.trendTitle}
        </h3>
        <p className="text-sm text-muted-foreground">{dict.kpis.trendDescription}</p>
        <KpiBarChart items={items} max={chartMax} />
      </section>
    </div>
  )
}
