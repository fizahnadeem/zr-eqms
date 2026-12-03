import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { FrameworkCards } from '@/features/accreditation/components/framework-cards'
import { ImportedFrameworks } from '@/features/accreditation/components/imported-frameworks'
import { getServerDictionary } from '@/lib/i18n/server'
import { getFrameworks } from '@/lib/services/accreditation'
import { getSession } from '@/lib/services/session'

export default async function AccreditationPage() {
  const [{ dict }, frameworks, session] = await Promise.all([getServerDictionary(), getFrameworks(), getSession()])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.accreditation.title} description={dict.accreditation.description} />
      {/* Signed in: the university's imported frameworks only. Demo mode: the labelled sample frameworks. */}
      {session ? (
        <ImportedFrameworks />
      ) : (
        <>
          <SampleNotice>{dict.accreditation.detail.sampleNotice}</SampleNotice>
          <FrameworkCards frameworks={frameworks} />
        </>
      )}
    </div>
  )
}
