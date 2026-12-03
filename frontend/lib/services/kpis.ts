// Service functions return sample data. Replace their bodies with API calls when the backend exists.
import { KPIS, KPI_QUESTIONS } from '@/features/kpis/data'
import type { Kpi, KpiQuestion } from '@/features/kpis/types'

export async function getKpis(): Promise<Kpi[]> {
  return KPIS
}

export async function getKpiQuestions(): Promise<KpiQuestion[]> {
  return KPI_QUESTIONS
}
