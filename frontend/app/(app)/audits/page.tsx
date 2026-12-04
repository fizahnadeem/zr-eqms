import { PageHeader } from '@/components/shared/page-header'
import { EmptyState } from '@/components/shared/empty-state'
import { AuditsView } from '@/features/audits/components/audits-view'
import { getServerDictionary } from '@/lib/i18n/server'
import { getAudits, getChecklists, getFindings, getRisks } from '@/lib/services/audits'

export default async function AuditsPage() {
  const [{ dict }, audits, checklists, findings, risks] = await Promise.all([
    getServerDictionary(),
    getAudits(),
    getChecklists(),
    getFindings(),
    getRisks(),
  ])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.audits.title} description={dict.audits.description} />
      {audits.length || checklists.length || findings.length || risks.length ? (
        <AuditsView audits={audits} checklists={checklists} findings={findings} risks={risks} />
      ) : (
        <EmptyState title={dict.common.emptyTitle} description={dict.common.notConnected} />
      )}
    </div>
  )
}
