'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AuditCalendar } from '@/features/audits/components/audit-calendar'
import { AuditChecklists } from '@/features/audits/components/audit-checklists'
import { AuditFindings } from '@/features/audits/components/audit-findings'
import { AuditKanban } from '@/features/audits/components/audit-kanban'
import { RiskRegister } from '@/features/audits/components/risk-register'
import type { AuditEvent, Checklist, Finding, Risk } from '@/features/audits/types'
import { useI18n } from '@/lib/i18n/i18n-context'

interface AuditsViewProps {
  audits: AuditEvent[]
  checklists: Checklist[]
  findings: Finding[]
  risks: Risk[]
}

export function AuditsView({ audits, checklists, findings, risks }: AuditsViewProps) {
  const { dict } = useI18n()

  return (
    <Tabs defaultValue="calendar">
      <TabsList variant="line" className="flex-wrap">
        <TabsTrigger value="calendar">{dict.audits.tabs.calendar}</TabsTrigger>
        <TabsTrigger value="checklists">{dict.audits.tabs.checklists}</TabsTrigger>
        <TabsTrigger value="findings">{dict.audits.tabs.findings}</TabsTrigger>
        <TabsTrigger value="kanban">{dict.audits.tabs.kanban}</TabsTrigger>
        <TabsTrigger value="risks">{dict.audits.tabs.risks}</TabsTrigger>
      </TabsList>
      <TabsContent value="calendar" className="pt-4">
        <AuditCalendar audits={audits} />
      </TabsContent>
      <TabsContent value="checklists" className="pt-4">
        <AuditChecklists checklists={checklists} />
      </TabsContent>
      <TabsContent value="findings" className="pt-4">
        <AuditFindings findings={findings} />
      </TabsContent>
      <TabsContent value="kanban" className="pt-4">
        <AuditKanban findings={findings} />
      </TabsContent>
      <TabsContent value="risks" className="pt-4">
        <RiskRegister risks={risks} />
      </TabsContent>
    </Tabs>
  )
}
