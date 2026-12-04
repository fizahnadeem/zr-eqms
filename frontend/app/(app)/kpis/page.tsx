import { PageHeader } from '@/components/shared/page-header'
import { EmptyState } from '@/components/shared/empty-state'
import { KpisView } from '@/features/kpis/components/kpis-view'
import { getServerDictionary } from '@/lib/i18n/server'
import { getKpiQuestions, getKpis } from '@/lib/services/kpis'

export default async function KpisPage() {
  const [{ dict }, kpis, questions] = await Promise.all([getServerDictionary(), getKpis(), getKpiQuestions()])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.kpis.title} description={dict.kpis.description} />
      {kpis.length ? (
        <KpisView kpis={kpis} questions={questions} />
      ) : (
        <EmptyState title={dict.common.emptyTitle} description={dict.common.notConnected} />
      )}
    </div>
  )
}
