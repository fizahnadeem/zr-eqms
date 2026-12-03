'use client'

import { useState } from 'react'
import { StatusBadge } from '@/components/shared/status-badge'
import {
  findingSeverityTone,
  findingStatusTone,
  formatAuditDate,
} from '@/features/audits/utils'
import type { Finding } from '@/features/audits/types'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'

export function AuditFindings({ findings }: { findings: Finding[] }) {
  const { dict, locale } = useI18n()
  const [selectedId, setSelectedId] = useState<string | undefined>(findings[0]?.id)

  const selected = findings.find((finding) => finding.id === selectedId) ?? findings[0]

  if (!selected) {
    return <p className="text-sm text-muted-foreground">{dict.audits.findings.noFindings}</p>
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <ul className="space-y-2" aria-label={dict.audits.tabs.findings}>
        {findings.map((finding) => {
          const isSelected = finding.id === selected.id
          return (
            <li key={finding.id}>
              <button
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedId(finding.id)}
                className={cn(
                  'flex w-full flex-col gap-2 rounded-lg border p-3 text-start transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  isSelected ? 'border-brand bg-muted' : 'border-border bg-card',
                )}
              >
                <span className="text-sm font-medium text-balance">{finding.title}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={findingSeverityTone(finding.severity)}>
                    {dict.audits.findings.severity[finding.severity]}
                  </StatusBadge>
                  <StatusBadge tone={findingStatusTone(finding.status)}>
                    {dict.audits.findings.status[finding.status]}
                  </StatusBadge>
                </span>
              </button>
            </li>
          )
        })}
      </ul>

      <article className="space-y-6 rounded-lg border border-border bg-card p-5">
        <header className="space-y-3">
          <h2 className="text-lg font-semibold text-balance">{selected.title}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={findingSeverityTone(selected.severity)}>
              {dict.audits.findings.severity[selected.severity]}
            </StatusBadge>
            <StatusBadge tone={findingStatusTone(selected.status)}>
              {dict.audits.findings.status[selected.status]}
            </StatusBadge>
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">{dict.audits.owner}</dt>
              <dd className="font-medium">{selected.owner}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{dict.audits.findings.dueDate}</dt>
              <dd className="font-medium tabular-nums">
                <time dateTime={selected.dueDate}>{formatAuditDate(selected.dueDate, locale)}</time>
              </dd>
            </div>
          </dl>
        </header>

        <section aria-labelledby="ai-root-cause" className="space-y-2 rounded-md border border-border bg-muted/50 p-4">
          <h3 id="ai-root-cause" className="text-sm font-semibold">
            {dict.audits.findings.aiRootCause}
          </h3>
          <p className="text-sm leading-relaxed">{selected.aiRootCause}</p>
          <p className="text-xs text-muted-foreground">{dict.audits.findings.aiRootCauseNote}</p>
        </section>

        <section aria-labelledby="closing-the-loop" className="space-y-3">
          <h3 id="closing-the-loop" className="text-sm font-semibold">
            {dict.audits.findings.timeline}
          </h3>
          <ol className="space-y-3 border-s border-border ps-4">
            {selected.timeline.map((entry) => (
              <li key={entry.id} className="space-y-0.5">
                <time dateTime={entry.date} className="block text-xs tabular-nums text-muted-foreground">
                  {formatAuditDate(entry.date, locale)}
                </time>
                <p className="text-sm">{entry.label}</p>
              </li>
            ))}
          </ol>
        </section>
      </article>
    </div>
  )
}
