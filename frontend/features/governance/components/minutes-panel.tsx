'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { Committee, Meeting } from '@/features/governance/types'
import { formatGovernanceDate, minutesStatusTone } from '@/features/governance/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function MinutesPanel({ meetings, committees }: { meetings: Meeting[]; committees: Committee[] }) {
  const { dict, locale } = useI18n()
  const committeeNames = new Map(committees.map((committee) => [committee.id, committee.name]))

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.governance.minutes.description}</p>
      <ul className="space-y-4">
        {meetings.map((meeting) => (
          <li key={meeting.id}>
            <article className="space-y-4 rounded-lg border border-border bg-card p-5">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h2 className="font-semibold text-balance">{committeeNames.get(meeting.committeeId)}</h2>
                  <p className="text-sm text-muted-foreground">
                    <time dateTime={meeting.date} className="tabular-nums text-foreground">
                      {formatGovernanceDate(meeting.date, locale)}
                    </time>
                    {` · ${dict.governance.minutes.attendees}: `}
                    <span className="tabular-nums">{meeting.attendees}</span>
                  </p>
                </div>
                <StatusBadge tone={minutesStatusTone(meeting.minutesStatus)}>
                  {dict.governance.minutes.status[meeting.minutesStatus]}
                </StatusBadge>
              </header>

              <section aria-labelledby={`actions-${meeting.id}`} className="space-y-2">
                <h3 id={`actions-${meeting.id}`} className="text-sm font-semibold">
                  {dict.governance.minutes.actions}
                </h3>
                {meeting.actions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{dict.governance.minutes.noActions}</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {meeting.actions.map((action) => (
                      <li key={action.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                        <span className="min-w-0">
                          <span className="block font-medium">{action.description}</span>
                          <span className="block text-xs text-muted-foreground">
                            {`${action.owner} · ${dict.governance.minutes.due} `}
                            <time dateTime={action.due} className="tabular-nums">
                              {formatGovernanceDate(action.due, locale)}
                            </time>
                          </span>
                        </span>
                        <StatusBadge tone={action.done ? 'success' : 'warning'}>
                          {action.done ? dict.governance.minutes.actionStatus.done : dict.governance.minutes.actionStatus.open}
                        </StatusBadge>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </article>
          </li>
        ))}
      </ul>
    </div>
  )
}
