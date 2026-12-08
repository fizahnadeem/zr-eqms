import { PlanGate } from '@/components/shared/plan-gate'
import { Suspense } from 'react'
import { PageHeader } from '@/components/shared/page-header'
import { AuditsView } from '@/features/audits/components/audits-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function AuditsPage() {
  const { dict } = await getServerDictionary()
  return (
    <div className="space-y-6">
      <PageHeader title={dict.audits.title} description={dict.audits.description} />
      {/* The open finding is kept in the URL (?finding=), read on the client. */}
      <PlanGate feature="quality">
        <Suspense>
          <AuditsView />
        </Suspense>
      </PlanGate>
    </div>
  )
}
