'use client'

import { ErrorState } from '@/components/shared/error-state'
import { DeadlinesCard } from '@/features/dashboard/components/deadlines-card'
import { InsightsCard } from '@/features/dashboard/components/insights-card'
import { ProgramComparisonCard } from '@/features/dashboard/components/program-comparison-card'
import { ReadinessCard } from '@/features/dashboard/components/readiness-card'
import { TrendCard } from '@/features/dashboard/components/trend-card'
import { useDashboard } from '@/features/dashboard/use-dashboard'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Phase 11, slice 4: the cards fed by GET /v1/dashboard. A card without data is left out. */
export function LiveDashboardCards() {
  const { dict } = useI18n()
  const { live, data, state, reload } = useDashboard()
  if (!live) return null
  if (state === 'error') return <ErrorState onRetry={() => void reload()} />
  if (!data) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }
  return (
    <div className="grid gap-6 xl:grid-cols-2" data-testid="dashboard-live-cards">
      <InsightsCard />
      {data.readiness.length > 0 && <ReadinessCard frameworks={data.readiness} />}
      <DeadlinesCard deadlines={data.deadlines} />
      {data.trend.length > 0 && <TrendCard trend={data.trend} target={data.target} />}
      {data.programs.length > 0 && <ProgramComparisonCard programs={data.programs} target={data.target} />}
    </div>
  )
}
