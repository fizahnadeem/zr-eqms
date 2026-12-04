// The dashboard's trend, programme comparison, deadlines, overdue actions and insights come from modules without
// a backend yet (outcomes phase 7, audits and actions phase 8): all empty until they exist.
import type { DeadlineEvent, Insight, OverdueAction, ProgramScore, TrendPoint } from '@/features/dashboard/types'
import { PLO_TARGET } from '@/lib/constants'

export async function getDashboardData() {
  return {
    trend: [] as TrendPoint[],
    target: PLO_TARGET,
    programs: [] as ProgramScore[],
    deadlines: [] as DeadlineEvent[],
    overdueActions: [] as OverdueAction[],
    insights: [] as Insight[],
  }
}
