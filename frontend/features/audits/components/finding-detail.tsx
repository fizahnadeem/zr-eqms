'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { FindingDetail as Finding } from '@/features/audits/types'
import type { AuditsData } from '@/features/audits/use-audits'
import { FINDING_STATUS_TONE, SEVERITY_TONE } from '@/features/audits/utils'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { ActionRow } from './action-row'
import { AddActionForm } from './add-action-form'
import { FindingTimeline } from './finding-timeline'
import { RootCauseForm } from './root-cause-form'
import { VerifyPanel } from './verify-panel'

interface FindingDetailProps {
  finding: Finding
  data: AuditsData
  canEdit: boolean
  canApprove: boolean
}

/** AUD-1: one finding through its whole loop: source, root cause, actions with evidence, verification, history. */
export function FindingDetail({ finding, data, canEdit, canApprove }: FindingDetailProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.audits
  const editable = canEdit && finding.status !== 'closed'

  return (
    <article className="min-w-0 space-y-6 rounded-lg border border-border bg-card p-5" aria-labelledby={`finding-${finding.id}`}>
      <header className="space-y-3">
        <p className="text-xs font-medium text-muted-foreground">
          {format(copy.detail.raisedBy, { code: finding.code, name: finding.raisedBy, date: formatDate(finding.createdAt.slice(0, 10), locale) })}
        </p>
        <h2 id={`finding-${finding.id}`} className="text-lg font-semibold text-balance">{finding.statement}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={SEVERITY_TONE[finding.severity]}>{copy.severity[finding.severity]}</StatusBadge>
          <StatusBadge tone={FINDING_STATUS_TONE[finding.status]}>{copy.findingStatus[finding.status]}</StatusBadge>
        </div>
        <p className="text-sm">
          <span className="text-muted-foreground">{copy.detail.source}: </span>
          {`${copy.source[finding.source.type]} · ${finding.source.label}`}
          {finding.source.type === 'kpi' && finding.source.target !== null && (
            <span className="ms-1 text-muted-foreground">
              {format(copy.detail.kpiNow, { latest: finding.source.latest ?? '—', target: finding.source.target })}
            </span>
          )}
        </p>
      </header>

      <RootCauseForm key={`${finding.id}-${finding.rootCause}`} findingId={finding.id} rootCause={finding.rootCause} editable={editable} onSave={(rootCause) => data.updateFinding(finding.id, { rootCause })} />

      <section aria-labelledby={`actions-${finding.id}`} className="space-y-3">
        <h3 id={`actions-${finding.id}`} className="text-sm font-semibold">{copy.actions.title}</h3>
        {finding.actions.length === 0 && <p className="text-sm text-muted-foreground">{copy.actions.none}</p>}
        <ul className="space-y-3">
          {finding.actions.map((action) => (
            <ActionRow key={`${action.id}-${action.status}-${action.evidenceCode}`} action={action} editable={editable} onUpdate={(patch) => data.updateAction(action.id, patch)} />
          ))}
        </ul>
        {editable && <AddActionForm findingId={finding.id} onAdd={(body) => data.addAction(finding.id, body)} />}
      </section>

      <VerifyPanel finding={finding} canApprove={canApprove} onClose={(note) => data.close(finding.id, note)} onReopen={(note) => data.reopen(finding.id, note)} />

      <section aria-labelledby={`history-${finding.id}`} className="space-y-3">
        <h3 id={`history-${finding.id}`} className="text-sm font-semibold">{copy.timeline.title}</h3>
        <FindingTimeline events={finding.events} />
      </section>
    </article>
  )
}
