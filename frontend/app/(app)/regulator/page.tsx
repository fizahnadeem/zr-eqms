import { EmptyState } from '@/components/shared/empty-state'
import { PageHeader } from '@/components/shared/page-header'
import { RegulatorView } from '@/features/regulator/components/regulator-view'
import { getServerDictionary } from '@/lib/i18n/server'
import { getSession } from '@/lib/services/session'

/** REG-1: the university's regulators and their rules, read-only. Signed in only: they belong to the university. */
export default async function RegulatorPage() {
  const [{ dict }, session] = await Promise.all([getServerDictionary(), getSession()])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.regulator.title} description={dict.regulator.description} />
      {session ? (
        <RegulatorView />
      ) : (
        <EmptyState title={dict.regulator.signedOut.title} description={dict.regulator.signedOut.description} />
      )}
    </div>
  )
}
