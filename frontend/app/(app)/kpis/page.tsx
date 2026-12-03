import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { KpisView } from '@/features/kpis/components/kpis-view'
import { getServerDictionary } from '@/lib/i18n/server'
import { getKpiQuestions, getKpis } from '@/lib/services/kpis'

export default async function KpisPage() {
  const [{ dict }, kpis, questions] = await Promise.all([getServerDictionary(), getKpis(), getKpiQuestions()])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.kpis.title} description={dict.kpis.description} />
      <SampleNotice>{dict.kpis.sampleNotice}</SampleNotice>
      <KpisView kpis={kpis} questions={questions} />
    </div>
  )
}
