'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { PolicyWithReview } from '@/features/governance/types'
import { formatGovernanceDate, policyStateTone } from '@/features/governance/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function PolicyRegister({ policies }: { policies: PolicyWithReview[] }) {
  const { dict, locale } = useI18n()
  const columns = dict.governance.policies.columns

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.governance.policies.description}</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[720px] text-sm">
          <caption className="sr-only">{dict.governance.tabs.policies}</caption>
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              <th scope="col" className="p-3 text-start font-medium">{columns.policy}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.owner}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.version}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.reviewDue}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.approvedOn}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.state}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {policies.map((policy) => (
              <tr key={policy.id}>
                <th scope="row" className="p-3 text-start font-medium">{policy.title}</th>
                <td className="p-3">{policy.owner}</td>
                <td className="p-3 tabular-nums">{policy.version}</td>
                <td className="p-3">
                  <time dateTime={policy.reviewDue} className="tabular-nums">
                    {formatGovernanceDate(policy.reviewDue, locale)}
                  </time>
                </td>
                <td className="p-3">
                  <time dateTime={policy.approvedOn} className="tabular-nums">
                    {formatGovernanceDate(policy.approvedOn, locale)}
                  </time>
                </td>
                <td className="p-3">
                  <StatusBadge tone={policyStateTone(policy.reviewState)}>
                    {dict.governance.policies.state[policy.reviewState]}
                  </StatusBadge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
