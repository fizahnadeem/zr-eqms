// KPIs (KPI-1, phase 8): shapes of the API in api/app/schemas/quality.py.
export type KpiCategory = 'teaching' | 'research' | 'students' | 'governance'
export type KpiUnit = 'percent' | 'number' | 'ratio'
export type KpiFrequency = 'monthly' | 'termly' | 'annual'
export type KpiDirection = 'higher' | 'lower'
export type KpiOwnerRole = 'qaDirector' | 'dean' | 'programCoordinator' | 'faculty' | 'universityAdmin'

export interface KpiPoint {
  period: string
  value: number
  note: string
  recordedBy: string
  recordedAt: string
}

export interface Kpi {
  id: string
  code: string
  name: string
  category: KpiCategory
  unit: KpiUnit
  direction: KpiDirection
  target: number
  frequency: KpiFrequency
  ownerRole: KpiOwnerRole
  values: KpiPoint[]
  latest: number | null
  /** Null until a value is recorded. */
  onTarget: boolean | null
  openFindings: number
  /** Phase 11: set when an administrator retires the KPI; its history stays, no new values. */
  retiredAt?: string | null
}

/** Phase 11: the fields an administrator can change; the code and the unit stay. */
export type KpiPatch = Partial<Pick<KpiInput, 'name' | 'category' | 'direction' | 'target' | 'frequency' | 'ownerRole'>>

export interface KpiInput {
  code: string
  name: string
  category: KpiCategory
  unit: KpiUnit
  direction: KpiDirection
  target: number
  frequency: KpiFrequency
  ownerRole: KpiOwnerRole
}

export interface KpiValueInput {
  period: string
  value: number
  note: string
}
