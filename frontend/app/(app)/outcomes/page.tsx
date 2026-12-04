import { EmptyState } from '@/components/shared/empty-state'
import { PageHeader } from '@/components/shared/page-header'
import { OutcomesView } from '@/features/outcomes/components/outcomes-view'
import { getServerDictionary } from '@/lib/i18n/server'
import { getOutcomesData } from '@/lib/services/outcomes'

export default async function OutcomesPage() {
  const [{ dict }, data] = await Promise.all([getServerDictionary(), getOutcomesData()])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.outcomes.title} description={dict.outcomes.description} />
      {data.plos.length ? (
        <OutcomesView data={data} />
      ) : (
        <EmptyState title={dict.common.emptyTitle} description={dict.common.notConnected} />
      )}
    </div>
  )
}
