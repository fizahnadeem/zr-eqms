export interface LocalizedText {
  en: string
  ar: string
}

export type KpiCategory = 'teaching' | 'research' | 'students' | 'governance'
export type KpiUnit = 'percent' | 'number' | 'ratio'
export type KpiFrequency = 'monthly' | 'termly' | 'annual'
export type KpiDirection = 'higher' | 'lower'
export type KpiStatus = 'onTarget' | 'belowTarget'

export interface TrendPoint {
  period: string
  value: number
}

export interface Kpi {
  id: string
  name: LocalizedText
  category: KpiCategory
  unit: KpiUnit
  owner: string
  frequency: KpiFrequency
  direction: KpiDirection
  target: number
  benchmark: number
  trend: TrendPoint[]
}

export interface ChartPoint {
  label: LocalizedText
  value: number
}

export interface KpiQuestion {
  id: string
  prompt: LocalizedText
  summary: LocalizedText
  chartUnit: KpiUnit
  chart: ChartPoint[]
}
