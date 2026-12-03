'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { Committee } from '@/features/governance/types'
import { committeeStatusTone, formatGovernanceDate } from '@/features/governance/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function CommitteesPanel({ committees }: { committees: Committee[] }) {
  const { dict, locale } = useI18n()

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.governance.committees.description}</p>
      <ul className="grid gap-4 lg:grid-cols-2">
        {committees.map((committee) => (
          <li key={committee.id}>
            <article className="h-full space-y-4 rounded-lg border border-border bg-card p-5">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h2 className="font-semibold text-balance">{committee.name}</h2>
                  <p className="text-sm leading-relaxed text-muted-foreground">{committee.purpose}</p>
                </div>
                <StatusBadge tone={committeeStatusTone(committee.status)}>
                  {dict.governance.committees.status[committee.status]}
                </StatusBadge>
              </header>

              <dl className="grid gap-3 text-sm sm:grid-cols-3">
                <div className="space-y-1">
                  <dt className="text-muted-foreground">{dict.governance.committees.chair}</dt>
                  <dd className="font-medium">{committee.chair}</dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-muted-foreground">{dict.governance.committees.cadence}</dt>
                  <dd className="font-medium">{dict.governance.committees.cadenceLabels[committee.cadence]}</dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-muted-foreground">{dict.governance.committees.nextMeeting}</dt>
                  <dd>
                    <time dateTime={committee.nextMeeting} className="font-medium tabular-nums">
                      {formatGovernanceDate(committee.nextMeeting, locale)}
                    </time>
                  </dd>
                </div>
              </dl>

              <section aria-labelledby={`members-${committee.id}`} className="space-y-2">
                <h3 id={`members-${committee.id}`} className="text-sm font-semibold">
                  {dict.governance.committees.members}
                </h3>
                <ul className="divide-y divide-border">
                  {committee.members.map((member) => (
                    <li key={member.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="font-medium">{member.name}</span>
                      <span className="text-muted-foreground">{member.role}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </article>
          </li>
        ))}
      </ul>
    </div>
  )
}
