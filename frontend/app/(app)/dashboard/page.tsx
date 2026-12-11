import { EmptyState } from '@/components/shared/empty-state'
import { PageHeader } from '@/components/shared/page-header'
import { DashboardContext } from '@/features/dashboard/components/dashboard-context'
import { LiveDashboardCards } from '@/features/dashboard/components/live-cards'
import { QualityCards } from '@/features/dashboard/components/quality-cards'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function DashboardPage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.dashboard.title} description={dict.dashboard.description} actions={<DashboardContext />} />
      {/* Signed in: the role's KPIs and the open findings and actions (phase 8). Signed out: the empty state. */}
      <QualityCards fallback={<EmptyState title={dict.common.emptyTitle} description={dict.common.notConnected} />} />
      {/* Signed in: readiness, deadlines, attainment trend and programme comparison (phase 11). */}
      <LiveDashboardCards />
    </div>
  )
}
