// Strategy (GOV-1, phase 11): shapes of the API in api/app/schemas/strategy.py.
import type { StatusTone } from '@/components/shared/status-badge'
import { errorCode } from '@/lib/api/server-errors'

export type GoalStatus = 'active' | 'achieved' | 'dropped'
export const GOAL_STATUSES: GoalStatus[] = ['active', 'achieved', 'dropped']

export interface GoalKpi {
  id: string
  code: string
  name: string
  unit: string
  direction: 'higher' | 'lower'
  target: number
  latest: number | null
  latestPeriod: string | null
  /** Null until the KPI has a value. */
  onTarget: boolean | null
  retired: boolean
}

export interface StrategicGoal {
  id: string
  code: string
  title: string
  description: string
  ownerName: string
  ownerId: string | null
  startsOn: string | null
  endsOn: string | null
  status: GoalStatus
  kpis: GoalKpi[]
  onTarget: number
  measured: number
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface GoalInput {
  title: string
  description: string
  ownerId?: string
  ownerName?: string
  startsOn: string | null
  endsOn: string | null
}

export interface GoalUpdate extends GoalInput {
  status: GoalStatus
  /** The goal's updatedAt as it was read, sent back unchanged: a goal saved since is refused (409 goal_changed). */
  updatedAt: string
}

/** The save lost a race: someone else saved the goal after this person opened it. */
export function goalChanged(failure: unknown): boolean {
  return errorCode(failure) === 'goal_changed'
}

export const GOAL_STATUS_TONE: Record<GoalStatus, StatusTone> = {
  active: 'brand',
  achieved: 'success',
  dropped: 'neutral',
}

/** Share of linked KPIs on target now, 0-100; null when the goal has no KPI with a value yet. */
export function goalProgress(goal: Pick<StrategicGoal, 'onTarget' | 'measured'>): number | null {
  return goal.measured === 0 ? null : Math.round((goal.onTarget / goal.measured) * 100)
}
