import { PageHeader } from '@/components/shared/page-header'
import { PlanGate } from '@/components/shared/plan-gate'
import { AcademicsView } from '@/features/academics/components/academics-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function AcademicsPage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.academics.title} description={dict.academics.description} />
      <PlanGate feature="outcomes">
        <AcademicsView />
      </PlanGate>
    </div>
  )
}
