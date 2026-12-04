'use client'

import type { FindingEvent } from '@/features/audits/types'
import { formatDate, formatDateTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/** AUD-1: the closing-the-loop history, every step with who and when, oldest first. */
export function FindingTimeline({ events }: { events: FindingEvent[] }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.audits.timeline

  function describe(event: FindingEvent): string {
    const detail = Object.fromEntries(Object.entries(event.detail).map(([key, value]) => [key, value === null ? '' : String(value)]))
    if (event.kind === 'raised') return format(copy.raised, { source: dict.audits.source[detail.source as 'audit' | 'kpi' | 'survey'] ?? detail.source, label: detail.label })
    if (event.kind === 'actionUpdated') {
      const status = (key: string) => dict.audits.actionStatus[detail[key] as 'todo' | 'inProgress' | 'done'] ?? detail[key]
      const base = detail.from === detail.to ? format(copy.actionEdited, { title: detail.title }) : format(copy.actionUpdated, { title: detail.title, to: status('to') })
      return detail.evidenceCode ? `${base} ${format(copy.evidence, { code: detail.evidenceCode })}` : base
    }
    if (event.kind === 'actionAdded') return format(copy.actionAdded, { ...detail, dueOn: detail.dueOn ? formatDate(detail.dueOn, locale) : '' })
    if (event.kind === 'kpiMeasured') return format(event.detail.onTarget ? copy.kpiMet : copy.kpiMissed, detail)
    if (event.kind === 'severity') {
      return format(copy.severity, { to: dict.audits.severity[detail.to as 'major' | 'minor' | 'observation'] ?? detail.to })
    }
    return format(copy[event.kind], detail)
  }

  return (
    <ol className="space-y-3 border-s-2 border-border ps-4" data-testid="finding-timeline">
      {events.map((event, index) => (
        <li key={`${event.at}-${index}`} className="relative space-y-0.5">
          <span aria-hidden="true" className="absolute -start-[1.4rem] top-1.5 size-2.5 rounded-full border-2 border-background bg-brand" />
          <p className="text-sm">{describe(event)}</p>
          {(event.kind === 'rootCause' || event.kind === 'closed' || event.kind === 'reopened') && event.detail[event.kind === 'rootCause' ? 'text' : 'note'] && (
            <p className="text-sm text-muted-foreground">{String(event.detail[event.kind === 'rootCause' ? 'text' : 'note'])}</p>
          )}
          <p className="text-xs text-muted-foreground">
            <time dateTime={event.at}>{formatDateTime(event.at, locale)}</time> · {event.actor}
          </p>
        </li>
      ))}
    </ol>
  )
}
