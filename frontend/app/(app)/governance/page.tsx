import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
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
      <SampleNotice>{dict.governance.sampleNotice}</SampleNotice>
      <GovernanceView committees={committees} meetings={meetings} policies={policies} decisions={decisions} />
    </div>
  )
}
