import { EmptyState } from '@/components/shared/empty-state'
import { PageHeader } from '@/components/shared/page-header'
import { ImportedFrameworks } from '@/features/accreditation/components/imported-frameworks'
import { getServerDictionary } from '@/lib/i18n/server'
import { getSession } from '@/lib/services/session'

export default async function AccreditationPage() {
  const [{ dict }, session] = await Promise.all([getServerDictionary(), getSession()])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.accreditation.title} description={dict.accreditation.description} />
      {/* Frameworks are the university's own records: signed in only. */}
      {session ? (
        <ImportedFrameworks />
      ) : (
        <EmptyState title={dict.accreditation.signedOut.title} description={dict.accreditation.signedOut.description} />
      )}
    </div>
  )
}
