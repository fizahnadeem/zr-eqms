'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useSession } from '@/features/auth/session-context'
import { useAudits } from '@/features/audits/use-audits'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { ActionBoard } from './action-board'
import { AuditList } from './audit-list'
import { FindingDetail } from './finding-detail'
import { FindingList } from './finding-list'
import { RiskRegister } from './risk-register'

/** Audits, findings and actions come only from the university's records (phase 8). */
export function AuditsView() {
  const { dict } = useI18n()
  const session = useSession()
  if (!session) return <EmptyState title={dict.audits.signedOut.title} description={dict.audits.signedOut.description} />
  return <LiveAudits />
}

function LiveAudits() {
  const { dict } = useI18n()
  const copy = dict.audits
  const router = useRouter()
  const params = useSearchParams()
  const { canEdit, canApprove } = usePermissions()
  const data = useAudits(params.get('finding'))
  const [tab, setTab] = useState(params.get('tab') === 'risks' ? 'risks' : 'findings')

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'loading') return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  async function openFinding(id: string) {
    setTab('findings')
    router.replace(`/audits?finding=${id}`, { scroll: false })
    await data.open(id)
  }

  return (
    <div className="space-y-4">
      {!canEdit && <ReadOnlyNotice />}
      <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
        <TabsList variant="line" className="flex-wrap">
          <TabsTrigger value="findings">{copy.tabs.findings}</TabsTrigger>
          <TabsTrigger value="actions">{copy.tabs.actions}</TabsTrigger>
          <TabsTrigger value="audits">{copy.tabs.audits}</TabsTrigger>
          <TabsTrigger value="risks">{copy.tabs.risks}</TabsTrigger>
        </TabsList>
        <TabsContent value="findings" className="pt-4">
          {data.findings.length === 0 || !data.finding ? (
            <EmptyState title={copy.empty.title} description={copy.empty.description} />
          ) : (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <FindingList findings={data.findings} selectedId={data.finding.id} onSelect={(id) => void openFinding(id)} />
              <FindingDetail key={data.finding.id} finding={data.finding} data={data} canEdit={canEdit} canApprove={canApprove} />
            </div>
          )}
        </TabsContent>
        <TabsContent value="actions" className="pt-4">
          <ActionBoard actions={data.actions} onOpen={(id) => void openFinding(id)} />
        </TabsContent>
        <TabsContent value="audits" className="pt-4">
          <AuditList
            audits={data.audits}
            canEdit={canEdit}
            onPlan={data.planAudit}
            onStatus={data.setAuditStatus}
            onRaised={(finding) => {
              setTab('findings')
              router.replace(`/audits?finding=${finding.id}`, { scroll: false })
              void data.showRaised(finding)
            }}
          />
        </TabsContent>
        <TabsContent value="risks" className="pt-4">
          <RiskRegister findings={data.findings} canEdit={canEdit} onOpenFinding={(id) => void openFinding(id)} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
