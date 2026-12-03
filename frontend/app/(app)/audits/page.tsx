import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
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
      <SampleNotice>{dict.audits.sampleNotice}</SampleNotice>
      <AuditsView audits={audits} checklists={checklists} findings={findings} risks={risks} />
    </div>
  )
}
