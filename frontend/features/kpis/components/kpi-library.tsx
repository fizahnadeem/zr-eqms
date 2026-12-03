'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Kpi, KpiCategory } from '@/features/kpis/types'
import { formatKpiValue, getKpiStatus, latestValue, STATUS_CLASS_NAME } from '@/features/kpis/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

type CategoryFilter = 'all' | KpiCategory
const CATEGORY_FILTERS: CategoryFilter[] = ['all', 'teaching', 'research', 'students', 'governance']

export function KpiLibrary({ kpis }: { kpis: Kpi[] }) {
  const { dict, locale } = useI18n()
  const lang = locale === 'ar' ? 'ar' : 'en'
  const [category, setCategory] = useState<CategoryFilter>('all')
  const visibleKpis = category === 'all' ? kpis : kpis.filter((kpi) => kpi.category === category)

  return (
    <div className="space-y-4">
      <div role="group" aria-label={dict.kpis.categoryLabel} className="flex flex-wrap gap-2">
        {CATEGORY_FILTERS.map((filter) => {
          const active = filter === category
          return (
            <Button
              key={filter}
              type="button"
              variant={active ? 'default' : 'outline'}
              aria-pressed={active}
              onClick={() => setCategory(filter)}
            >
              {dict.kpis.categories[filter]}
            </Button>
          )
        })}
      </div>

      {visibleKpis.length === 0 ? (
        <p className="text-sm text-muted-foreground">{dict.kpis.noKpis}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {visibleKpis.map((kpi) => {
            const status = getKpiStatus(kpi)
            return (
              <li key={kpi.id} className="rounded-xl border border-border bg-card p-4 text-card-foreground">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-medium text-balance">{kpi.name[lang]}</h3>
                  <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_CLASS_NAME[status]}`}>
                    {dict.kpis.status[status]}
                  </span>
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-muted-foreground">{dict.kpis.columns.latest}</dt>
                    <dd className="font-semibold tabular-nums">{formatKpiValue(latestValue(kpi), kpi.unit, lang)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{dict.kpis.columns.target}</dt>
                    <dd className="tabular-nums">{formatKpiValue(kpi.target, kpi.unit, lang)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{dict.kpis.frequencyLabel}</dt>
                    <dd>{dict.kpis.frequency[kpi.frequency]}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-sm text-muted-foreground">
                  {dict.kpis.owner}: {kpi.owner}
                </p>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
