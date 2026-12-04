import { PageHeader } from '@/components/shared/page-header'
import { EmptyState } from '@/components/shared/empty-state'
import { GovernanceView } from '@/features/governance/components/governance-view'
import { getServerDictionary } from '@/lib/i18n/server'
import { getCommittees, getDecisions, getMeetings, getPolicies } from '@/lib/services/governance'

export default async function GovernancePage() {
  const [{ dict }, committees, meetings, policies, decisions] = await Promise.all([
    getServerDictionary(),
    getCommittees(),
    getMeetings(),
    getPolicies(),
    getDecisions(),
  ])

  return (
    <div className="space-y-6">
      <PageHeader title={dict.governance.title} description={dict.governance.description} />
      {committees.length || meetings.length || policies.length || decisions.length ? (
        <GovernanceView committees={committees} meetings={meetings} policies={policies} decisions={decisions} />
      ) : (
        <EmptyState title={dict.common.emptyTitle} description={dict.common.notConnected} />
      )}
    </div>
  )
}
