// Service functions return mock data. Replace their bodies with API calls when the backend exists.
import { DEADLINES, INSIGHTS_SEED, OVERDUE_ACTIONS, PLO_TARGET, PLO_TREND, PROGRAM_SCORES } from '@/features/dashboard/data'

export async function getDashboardData() {
  return {
    trend: PLO_TREND,
    target: PLO_TARGET,
    programs: PROGRAM_SCORES,
    deadlines: DEADLINES,
    overdueActions: OVERDUE_ACTIONS,
    insights: INSIGHTS_SEED,
  }
}
