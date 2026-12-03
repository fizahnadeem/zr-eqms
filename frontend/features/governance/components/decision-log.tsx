'use client'

import type { Committee, Decision } from '@/features/governance/types'
import { formatGovernanceDate } from '@/features/governance/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function DecisionLog({ decisions, committees }: { decisions: Decision[]; committees: Committee[] }) {
  const { dict, locale } = useI18n()
  const committeeNames = new Map(committees.map((committee) => [committee.id, committee.name]))

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.governance.decisions.description}</p>
      <ol className="space-y-4">
        {decisions.map((decision) => (
          <li key={decision.id}>
            <article className="space-y-3 rounded-lg border border-border bg-card p-5">
              <header className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="text-muted-foreground">
                  {`${dict.governance.decisions.committee}: `}
                  <span className="font-medium text-foreground">{committeeNames.get(decision.committeeId)}</span>
                </p>
                <time dateTime={decision.date} className="tabular-nums text-muted-foreground">
                  {formatGovernanceDate(decision.date, locale)}
                </time>
              </header>
              <h2 className="font-semibold text-balance">{decision.summary}</h2>
              <div className="space-y-1 text-sm">
                <p className="text-muted-foreground">{dict.governance.decisions.rationale}</p>
                <p className="leading-relaxed">{decision.rationale}</p>
              </div>
            </article>
          </li>
        ))}
      </ol>
    </div>
  )
}
