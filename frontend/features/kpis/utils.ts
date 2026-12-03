import type { Kpi, KpiStatus, KpiUnit } from './types'

export const STATUS_CLASS_NAME: Record<KpiStatus, string> = {
  onTarget: 'bg-accent text-accent-foreground',
  belowTarget: 'bg-destructive/10 text-destructive',
}

export function latestValue(kpi: Kpi): number {
  return kpi.trend[kpi.trend.length - 1]?.value ?? 0
}

export function previousValue(kpi: Kpi): number | undefined {
  return kpi.trend[kpi.trend.length - 2]?.value
}

export function getKpiStatus(kpi: Kpi): KpiStatus {
  const latest = latestValue(kpi)
  const met = kpi.direction === 'higher' ? latest >= kpi.target : latest <= kpi.target
  return met ? 'onTarget' : 'belowTarget'
}

export function getGapToTarget(kpi: Kpi): number {
  return latestValue(kpi) - kpi.target
}

export function formatKpiValue(value: number, unit: KpiUnit, locale: string): string {
  const formatted = value.toLocaleString(locale, { maximumFractionDigits: 1 })
  if (unit === 'percent') return `${formatted}%`
  if (unit === 'ratio') return `${formatted}:1`
  return formatted
}
