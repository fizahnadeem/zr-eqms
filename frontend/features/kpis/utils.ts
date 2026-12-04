import type { Kpi, KpiUnit } from './types'

export function formatKpiValue(value: number, unit: KpiUnit, locale: string): string {
  const formatted = value.toLocaleString(locale === 'ar' ? 'ar' : 'en', { maximumFractionDigits: 2 })
  if (unit === 'percent') return `${formatted}%`
  if (unit === 'ratio') return `${formatted}:1`
  return formatted
}

/** Signed distance from target in the KPI's good direction: positive is better than target. */
export function gapToTarget(kpi: Kpi): number | null {
  if (kpi.latest === null) return null
  const gap = kpi.latest - kpi.target
  return Math.round((kpi.direction === 'higher' ? gap : -gap) * 100) / 100
}

/** A finding statement to start from when a KPI misses its target (AUD-1 step 1). */
export function missedTargetStatement(kpi: Kpi, format: (template: string, values: Record<string, string | number>) => string, template: string, locale: string): string {
  const latest = kpi.values[kpi.values.length - 1]
  if (!latest) return ''
  return format(template, {
    name: kpi.name,
    period: latest.period,
    value: formatKpiValue(latest.value, kpi.unit, locale),
    target: formatKpiValue(kpi.target, kpi.unit, locale),
  })
}
