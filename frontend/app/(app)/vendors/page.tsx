import { PageHeader } from '@/components/shared/page-header'
import { EmptyState } from '@/components/shared/empty-state'
import { todayIsoDate } from '@/features/governance/utils'
import { VendorsView } from '@/features/vendors/components/vendors-view'
import { getServerDictionary } from '@/lib/i18n/server'
import { getVendors } from '@/lib/services/vendors'

export default async function VendorsPage() {
  const [{ locale, dict }, vendors] = await Promise.all([getServerDictionary(), getVendors()])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.vendors.title} description={dict.vendors.description} />
      {vendors.length ? (
        <VendorsView vendors={vendors} labels={dict.vendors} locale={locale} referenceDate={todayIsoDate()} />
      ) : (
        <EmptyState title={dict.common.emptyTitle} description={dict.common.notConnected} />
      )}
    </div>
  )
}
