import { Suspense } from 'react'
import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { EvidenceView } from '@/features/evidence/components/evidence-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function EvidencePage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.evidence.title} description={dict.evidence.description} />
      <SampleNotice>{dict.evidence.sampleNotice}</SampleNotice>
      <Suspense>
        <EvidenceView />
      </Suspense>
    </div>
  )
}
