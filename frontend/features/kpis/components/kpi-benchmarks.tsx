'use client'

import { STATUS_CLASS_NAME, formatKpiValue, getGapToTarget, getKpiStatus, latestValue } from '@/features/kpis/utils'
import type { Kpi } from '@/features/kpis/types'
import { useI18n } from '@/lib/i18n/i18n-context'

export function KpiBenchmarks({ kpis }: { kpis: Kpi[] }) {
  const { dict, locale } = useI18n()
  const lang = locale === 'ar' ? 'ar' : 'en'

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card text-card-foreground">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="sr-only">{dict.kpis.benchmarksCaption}</caption>
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th scope="col" className="px-4 py-3 text-start font-medium">{dict.kpis.columns.name}</th>
            <th scope="col" className="px-4 py-3 text-start font-medium">{dict.kpis.columns.latest}</th>
            <th scope="col" className="px-4 py-3 text-start font-medium">{dict.kpis.columns.target}</th>
            <th scope="col" className="px-4 py-3 text-start font-medium">{dict.kpis.columns.benchmark}</th>
            <th scope="col" className="px-4 py-3 text-start font-medium">{dict.kpis.columns.gap}</th>
            <th scope="col" className="px-4 py-3 text-start font-medium">{dict.kpis.columns.status}</th>
          </tr>
        </thead>
        <tbody>
          {kpis.map((kpi) => {
            const status = getKpiStatus(kpi)
            const gap = getGapToTarget(kpi)
            return (
              <tr key={kpi.id} className="border-b border-border last:border-b-0">
                <th scope="row" className="px-4 py-3 text-start font-medium">{kpi.name[lang]}</th>
                <td className="px-4 py-3 tabular-nums">{formatKpiValue(latestValue(kpi), kpi.unit, lang)}</td>
                <td className="px-4 py-3 tabular-nums">{formatKpiValue(kpi.target, kpi.unit, lang)}</td>
                <td className="px-4 py-3 tabular-nums">{formatKpiValue(kpi.benchmark, kpi.unit, lang)}</td>
                <td className="px-4 py-3 tabular-nums">
                  {gap > 0 ? '+' : ''}
                  {formatKpiValue(gap, kpi.unit, lang)}
                </td>
                <td className="px-4 py-3">
                  <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_CLASS_NAME[status]}`}>
                    {dict.kpis.status[status]}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
