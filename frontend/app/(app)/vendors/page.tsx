import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { todayIsoDate } from '@/features/governance/utils'
import { VendorsView } from '@/features/vendors/components/vendors-view'
import { getServerDictionary } from '@/lib/i18n/server'
import { getVendors } from '@/lib/services/vendors'

export default async function VendorsPage() {
  const [{ locale, dict }, vendors] = await Promise.all([getServerDictionary(), getVendors()])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.vendors.title} description={dict.vendors.description} />
      <SampleNotice>{dict.vendors.sampleNotice}</SampleNotice>
      <VendorsView vendors={vendors} labels={dict.vendors} locale={locale} referenceDate={todayIsoDate()} />
    </div>
  )
}
