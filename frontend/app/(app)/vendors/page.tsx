import { PageHeader } from '@/components/shared/page-header'
import { PlanGate } from '@/components/shared/plan-gate'
import { VendorsView } from '@/features/vendors/components/vendors-view'
import { GOVERNANCE_FEATURE } from '@/lib/constants'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function VendorsPage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.vendors.title} description={dict.vendors.description} />
      <PlanGate feature={GOVERNANCE_FEATURE}>
        <VendorsView />
      </PlanGate>
    </div>
  )
}
