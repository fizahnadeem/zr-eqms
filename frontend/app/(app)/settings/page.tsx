import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { SettingsView } from '@/features/settings/components/settings-view'
import { getServerDictionary } from '@/lib/i18n/server'

export default async function SettingsPage() {
  const { dict } = await getServerDictionary()

  return (
    <div className="space-y-6">
      <PageHeader title={dict.settings.title} description={dict.settings.description} />
      <SampleNotice>{dict.settings.sampleNotice}</SampleNotice>
      <SettingsView />
    </div>
  )
}
