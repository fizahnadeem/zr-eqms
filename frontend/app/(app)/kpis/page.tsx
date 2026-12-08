import { PlanGate } from '@/components/shared/plan-gate'
import { PageHeader } from '@/components/shared/page-header'
import { KpisView } from '@/features/kpis/components/kpis-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function KpisPage() {
  const { dict } = await getServerDictionary()
  return (
    <div className="space-y-6">
      <PageHeader title={dict.kpis.title} description={dict.kpis.description} />
      <PlanGate feature="quality">
        <KpisView />
      </PlanGate>
    </div>
  )
}
