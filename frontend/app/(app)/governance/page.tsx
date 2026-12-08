import { Suspense } from 'react'
import { PageHeader } from '@/components/shared/page-header'
import { PlanGate } from '@/components/shared/plan-gate'
import { GovernanceView } from '@/features/governance/components/governance-view'
import { GOVERNANCE_FEATURE } from '@/lib/constants'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function GovernancePage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.governance.title} description={dict.governance.description} />
      {/* The plan gate reads GOVERNANCE_FEATURE only, so moving governance to another plan touches no screen. */}
      <PlanGate feature={GOVERNANCE_FEATURE}>
        <Suspense>
          <GovernanceView />
        </Suspense>
      </PlanGate>
    </div>
  )
}
