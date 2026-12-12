import { PageHeader } from '@/components/shared/page-header'
import { ReportsView } from '@/features/reports/components/reports-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function ReportsPage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.reports.title} description={dict.reports.description} />
      <ReportsView />
    </div>
  )
}
