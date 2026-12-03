'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CommitteesPanel } from '@/features/governance/components/committees-panel'
import { DecisionLog } from '@/features/governance/components/decision-log'
import { MinutesPanel } from '@/features/governance/components/minutes-panel'
import { PolicyRegister } from '@/features/governance/components/policy-register'
import type { Committee, Decision, Meeting, PolicyWithReview } from '@/features/governance/types'
import { useI18n } from '@/lib/i18n/i18n-context'

interface GovernanceViewProps {
  committees: Committee[]
  meetings: Meeting[]
  policies: PolicyWithReview[]
  decisions: Decision[]
}

export function GovernanceView({ committees, meetings, policies, decisions }: GovernanceViewProps) {
  const { dict } = useI18n()

  return (
    <Tabs defaultValue="committees">
      <TabsList variant="line" className="flex-wrap">
        <TabsTrigger value="committees">{dict.governance.tabs.committees}</TabsTrigger>
        <TabsTrigger value="minutes">{dict.governance.tabs.minutes}</TabsTrigger>
        <TabsTrigger value="policies">{dict.governance.tabs.policies}</TabsTrigger>
        <TabsTrigger value="decisions">{dict.governance.tabs.decisions}</TabsTrigger>
      </TabsList>
      <TabsContent value="committees" className="pt-4">
        <CommitteesPanel committees={committees} />
      </TabsContent>
      <TabsContent value="minutes" className="pt-4">
        <MinutesPanel meetings={meetings} committees={committees} />
      </TabsContent>
      <TabsContent value="policies" className="pt-4">
        <PolicyRegister policies={policies} />
      </TabsContent>
      <TabsContent value="decisions" className="pt-4">
        <DecisionLog decisions={decisions} committees={committees} />
      </TabsContent>
    </Tabs>
  )
}
