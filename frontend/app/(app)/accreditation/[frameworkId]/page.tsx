import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { FrameworkDetail } from '@/features/accreditation/components/framework-detail'
import { LiveFrameworkDetail } from '@/features/accreditation/components/live-framework-detail'
import { isLiveId } from '@/features/accreditation/live-utils'
import { formatDate } from '@/lib/format'
import { interpolate } from '@/lib/i18n/dictionaries'
import { getServerDictionary } from '@/lib/i18n/server'
import { getFramework } from '@/lib/services/accreditation'
import { getSession } from '@/lib/services/session'

export default async function AccreditationFrameworkPage({ params }: { params: Promise<{ frameworkId: string }> }) {
  const { frameworkId } = await params
  const [{ dict, locale }, framework] = await Promise.all([getServerDictionary(), getFramework(frameworkId)])
  if (!framework) {
    // Imported frameworks (UUIDs) load on the client from the live records; their page has its own header.
    if (isLiveId(frameworkId) && (await getSession())) return <LiveFrameworkDetail frameworkId={frameworkId} />
    notFound()
  }

  const copy = dict.accreditation.frameworks
  const description = `${interpolate(copy.body, { body: framework.body })} · ${interpolate(copy.version, {
    version: framework.version,
    date: formatDate(framework.importedOn, locale),
  })}`

  return (
    <div className="space-y-6">
      <PageHeader title={framework.name} description={description} />
      <SampleNotice>{dict.accreditation.detail.sampleNotice}</SampleNotice>
      <FrameworkDetail framework={framework} />
    </div>
  )
}
