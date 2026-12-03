'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import { auditStatusTone, formatAuditDate } from '@/features/audits/utils'
import type { AuditEvent } from '@/features/audits/types'
import { useI18n } from '@/lib/i18n/i18n-context'

export function AuditCalendar({ audits }: { audits: AuditEvent[] }) {
  const { dict, locale } = useI18n()

  if (audits.length === 0) {
    return <p className="text-sm text-muted-foreground">{dict.audits.noAudits}</p>
  }

  const chronological = [...audits].sort((a, b) => a.date.localeCompare(b.date))

  return (
    <ol className="divide-y divide-border rounded-lg border border-border bg-card">
      {chronological.map((audit) => (
        <li key={audit.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="font-medium text-balance">{audit.title}</p>
            <p className="text-sm text-muted-foreground">{`${dict.audits.scope}: ${audit.scope}`}</p>
            <p className="text-sm text-muted-foreground">{`${dict.audits.auditor}: ${audit.auditor}`}</p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <time dateTime={audit.date} className="text-sm tabular-nums">
              {formatAuditDate(audit.date, locale)}
            </time>
            <StatusBadge tone={auditStatusTone(audit.status)}>{dict.audits.auditStatus[audit.status]}</StatusBadge>
          </div>
        </li>
      ))}
    </ol>
  )
}
