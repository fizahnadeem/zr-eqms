import { PlanGate } from '@/components/shared/plan-gate'
import { PageHeader } from '@/components/shared/page-header'
import { OutcomesView } from '@/features/outcomes/components/outcomes-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function OutcomesPage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.outcomes.title} description={dict.outcomes.description} />
      <PlanGate feature="outcomes">
        <OutcomesView />
      </PlanGate>
    </div>
  )
}
