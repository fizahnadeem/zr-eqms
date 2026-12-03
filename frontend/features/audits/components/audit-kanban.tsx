'use client'

import { useState } from 'react'
import { StatusBadge } from '@/components/shared/status-badge'
import type { Finding, FindingStatus } from '@/features/audits/types'
import {
  FINDING_STATUSES,
  findingSeverityTone,
  groupFindingsByStatus,
} from '@/features/audits/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function AuditKanban({ findings }: { findings: Finding[] }) {
  const { dict } = useI18n()
  const [statusById, setStatusById] = useState<Record<string, FindingStatus>>(() =>
    Object.fromEntries(findings.map((finding) => [finding.id, finding.status])),
  )

  const currentFindings = findings.map((finding) => ({ ...finding, status: statusById[finding.id] ?? finding.status }))
  const groups = groupFindingsByStatus(currentFindings)

  function moveFinding(findingId: string, status: FindingStatus) {
    setStatusById((previous) => ({ ...previous, [findingId]: status }))
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.audits.board.description}</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {FINDING_STATUSES.map((status) => (
          <section
            key={status}
            aria-labelledby={`column-${status}`}
            className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-muted/40 p-3"
          >
            <header className="flex items-center justify-between gap-2">
              <h2 id={`column-${status}`} className="text-sm font-semibold">
                {dict.audits.findings.status[status]}
              </h2>
              <span className="text-xs tabular-nums text-muted-foreground">{groups[status].length}</span>
            </header>

            {groups[status].length === 0 ? (
              <p className="text-sm text-muted-foreground">{dict.audits.board.empty}</p>
            ) : (
              <ul className="space-y-2">
                {groups[status].map((finding) => (
                  <li key={finding.id} className="space-y-3 rounded-md border border-border bg-card p-3">
                    <p className="text-sm font-medium text-balance">{finding.title}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StatusBadge tone={findingSeverityTone(finding.severity)}>
                        {dict.audits.findings.severity[finding.severity]}
                      </StatusBadge>
                      <span className="text-xs text-muted-foreground">{finding.owner}</span>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="shrink-0">{dict.audits.board.move}</span>
                      <select
                        aria-label={`${dict.audits.board.moveLabel}: ${finding.title}`}
                        value={finding.status}
                        onChange={(event) => moveFinding(finding.id, event.target.value as FindingStatus)}
                        className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {FINDING_STATUSES.map((option) => (
                          <option key={option} value={option}>
                            {dict.audits.findings.status[option]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  )
}
