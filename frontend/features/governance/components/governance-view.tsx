'use client'

import { useSearchParams } from 'next/navigation'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useSession } from '@/features/auth/session-context'
import { CommitteesPanel } from '@/features/governance/components/committees-panel'
import { DecisionLog } from '@/features/governance/components/decision-log'
import { MinutesPanel } from '@/features/governance/components/minutes-panel'
import { PolicyRegister } from '@/features/governance/components/policy-register'
import { PublicPagePanel } from '@/features/governance/components/public-page-panel'
import { StrategyPanel } from '@/features/governance/components/strategy-panel'
import { WorkflowsPanel } from '@/features/governance/components/workflows-panel'
import { useGovernance } from '@/features/governance/use-governance'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

const TABS = ['committees', 'minutes', 'policies', 'decisions', 'strategy', 'workflows', 'publicPage'] as const
type Tab = (typeof TABS)[number]

/** Governance comes only from the university's live records (phase 10); without a session there is nothing to show. */
export function GovernanceView() {
  const { dict } = useI18n()
  const session = useSession()
  if (!session) return <EmptyState title={dict.governance.signedOut.title} description={dict.governance.signedOut.description} />
  return <LiveGovernance />
}

function LiveGovernance() {
  const { dict } = useI18n()
  const copy = dict.governance
  const permissions = usePermissions()
  const governance = useGovernance(permissions.canEdit)
  const requested = useSearchParams().get('tab')
  const initial: Tab = TABS.includes(requested as Tab) ? (requested as Tab) : 'committees'
  const { data } = governance

  if (governance.state === 'error') return <ErrorState onRetry={() => void governance.reload()} />
  if (!data) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }
  const refresh = governance.refresh

  return (
    <div className="space-y-4">
      {!permissions.canEdit && <ReadOnlyNotice />}
      <Tabs defaultValue={initial}>
        <TabsList variant="line" className="flex-wrap">
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {copy.tabs[tab]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="committees" className="pt-4">
          <CommitteesPanel committees={data.committees} people={data.people} onChanged={refresh} />
        </TabsContent>
        <TabsContent value="minutes" className="pt-4">
          <MinutesPanel meetings={data.meetings} committees={data.committees} people={data.people} onChanged={refresh} />
        </TabsContent>
        <TabsContent value="policies" className="pt-4">
          <PolicyRegister policies={data.policies} people={data.people} onChanged={refresh} />
        </TabsContent>
        <TabsContent value="decisions" className="pt-4">
          <DecisionLog decisions={data.decisions} committees={data.committees} meetings={data.meetings} onChanged={refresh} />
        </TabsContent>
        <TabsContent value="strategy" className="pt-4">
          <StrategyPanel />
        </TabsContent>
        <TabsContent value="workflows" className="pt-4">
          <WorkflowsPanel />
        </TabsContent>
        <TabsContent value="publicPage" className="pt-4">
          <PublicPagePanel settings={data.transparency} policies={data.policies} committees={data.committees} onChanged={refresh} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
