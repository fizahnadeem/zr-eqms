'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { FindingSummary } from '@/features/audits/types'
import { FINDING_STATUS_TONE, SEVERITY_TONE } from '@/features/audits/utils'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'

export function FindingList({ findings, selectedId, onSelect }: { findings: FindingSummary[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const { dict, format } = useI18n()
  const copy = dict.audits

  return (
    <ul className="space-y-2" aria-label={copy.tabs.findings}>
      {findings.map((finding) => (
        <li key={finding.id}>
          <button
            type="button"
            aria-pressed={finding.id === selectedId}
            onClick={() => onSelect(finding.id)}
            className={cn(
              'flex w-full flex-col gap-2 rounded-lg border p-3 text-start transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              finding.id === selectedId ? 'border-brand bg-muted' : 'border-border bg-card',
            )}
          >
            <span className="text-xs font-medium text-muted-foreground">{`${finding.code} · ${copy.source[finding.source]}: ${finding.sourceLabel}`}</span>
            <span className="line-clamp-2 text-sm font-medium">{finding.statement}</span>
            <span className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={SEVERITY_TONE[finding.severity]}>{copy.severity[finding.severity]}</StatusBadge>
              <StatusBadge tone={FINDING_STATUS_TONE[finding.status]}>{copy.findingStatus[finding.status]}</StatusBadge>
              {finding.actionsTotal > 0 && (
                <span className="text-xs text-muted-foreground">{format(copy.actionsDone, { done: finding.actionsDone, total: finding.actionsTotal })}</span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
