import { Suspense } from 'react'
import { PageHeader } from '@/components/shared/page-header'
import { EvidenceView } from '@/features/evidence/components/evidence-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function EvidencePage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.evidence.title} description={dict.evidence.description} />
      <Suspense>
        <EvidenceView />
      </Suspense>
    </div>
  )
}
