import { EmptyState } from '@/components/shared/empty-state'
import { PageHeader } from '@/components/shared/page-header'
import { AttentionList } from '@/features/dashboard/components/attention-list'
import { DashboardContext } from '@/features/dashboard/components/dashboard-context'
import { DeadlinesCard } from '@/features/dashboard/components/deadlines-card'
import { InsightsCard } from '@/features/dashboard/components/insights-card'
import { ProgramComparisonCard } from '@/features/dashboard/components/program-comparison-card'
import { QualityCards } from '@/features/dashboard/components/quality-cards'
import { ReadinessCard } from '@/features/dashboard/components/readiness-card'
import { TrendCard } from '@/features/dashboard/components/trend-card'
import { getServerDictionary } from '@/lib/i18n/server'
import { getFrameworks } from '@/lib/services/accreditation'
import { getDashboardData } from '@/lib/services/dashboard'

export default async function DashboardPage() {
  const [{ dict }, frameworks, data] = await Promise.all([getServerDictionary(), getFrameworks(), getDashboardData()])

  const hasData =
    frameworks.length > 0 ||
    data.overdueActions.length > 0 ||
    data.trend.length > 0 ||
    data.programs.length > 0 ||
    data.deadlines.length > 0 ||
    data.insights.length > 0

  return (
    <div className="space-y-6">
      <PageHeader title={dict.dashboard.title} description={dict.dashboard.description} actions={<DashboardContext />} />
      {/* Signed in: the role's KPIs and the open findings and actions (phase 8). */}
      <QualityCards fallback={hasData ? null : <EmptyState title={dict.common.emptyTitle} description={dict.common.notConnected} />} />
      {/* Each card needs a data source; until its module is connected the card is left out. */}
      {hasData && (
        <div className="grid gap-6 xl:grid-cols-2">
          {frameworks.length > 0 && <ReadinessCard frameworks={frameworks} />}
          {(frameworks.length > 0 || data.overdueActions.length > 0) && (
            <AttentionList frameworks={frameworks} overdueActions={data.overdueActions} />
          )}
          {data.trend.length > 0 && <TrendCard trend={data.trend} target={data.target} />}
          {data.programs.length > 0 && <ProgramComparisonCard programs={data.programs} target={data.target} />}
          {data.deadlines.length > 0 && <DeadlinesCard deadlines={data.deadlines} />}
          {data.insights.length > 0 && <InsightsCard insights={data.insights} />}
        </div>
      )}
    </div>
  )
}
