import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { AdminView } from '@/features/admin/components/admin-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function AdminPage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.admin.title} description={dict.admin.description} />
      <SampleNotice>{dict.admin.sampleNotice}</SampleNotice>
      <AdminView />
    </div>
  )
}
