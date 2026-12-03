import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { AttentionList } from '@/features/dashboard/components/attention-list'
import { DashboardContext } from '@/features/dashboard/components/dashboard-context'
import { DeadlinesCard } from '@/features/dashboard/components/deadlines-card'
import { InsightsCard } from '@/features/dashboard/components/insights-card'
import { ProgramComparisonCard } from '@/features/dashboard/components/program-comparison-card'
import { ReadinessCard } from '@/features/dashboard/components/readiness-card'
import { TrendCard } from '@/features/dashboard/components/trend-card'
import { getServerDictionary } from '@/lib/i18n/server'
import { getFrameworks } from '@/lib/services/accreditation'
import { getDashboardData } from '@/lib/services/dashboard'

export default async function DashboardPage() {
  const [{ dict }, frameworks, data] = await Promise.all([getServerDictionary(), getFrameworks(), getDashboardData()])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.dashboard.title} description={dict.dashboard.description} actions={<DashboardContext />} />
      <SampleNotice>{dict.dashboard.sampleNotice}</SampleNotice>
      <div className="grid gap-6 xl:grid-cols-2">
        <ReadinessCard frameworks={frameworks} />
        <AttentionList frameworks={frameworks} overdueActions={data.overdueActions} />
        <TrendCard trend={data.trend} target={data.target} />
        <ProgramComparisonCard programs={data.programs} target={data.target} />
        <DeadlinesCard deadlines={data.deadlines} />
        <InsightsCard insights={data.insights} />
      </div>
    </div>
  )
}
