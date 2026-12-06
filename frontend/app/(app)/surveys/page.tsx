import { PlanGate } from '@/components/shared/plan-gate'
import { PageHeader } from '@/components/shared/page-header'
import { SurveysView } from '@/features/surveys/components/surveys-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function SurveysPage() {
  const { dict } = await getServerDictionary()
  return (
    <div className="space-y-6">
      <PageHeader title={dict.surveys.title} description={dict.surveys.description} />
      <PlanGate feature="quality">
        <SurveysView />
      </PlanGate>
    </div>
  )
}
