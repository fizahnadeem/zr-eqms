// KPIs (KPI-1, phase 8) have no backend yet: empty until they do.
import type { Kpi, KpiQuestion } from '@/features/kpis/types'

export async function getKpis(): Promise<Kpi[]> {
  return []
}

export async function getKpiQuestions(): Promise<KpiQuestion[]> {
  return []
}
