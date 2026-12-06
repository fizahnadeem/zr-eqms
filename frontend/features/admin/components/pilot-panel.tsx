'use client'

import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { StatusBadge } from '@/components/shared/status-badge'
import type { PilotStatus } from '@/features/admin/types'
import { apiRequest } from '@/lib/api/browser-client'
import { formatDate, formatDateTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/**
 * Phase 9 legal gate, read-only for the university's administrators (GET /v1/pilot): whether the workspace may
 * hold real data, the written approval in force, and when the university's access ends. Only the operator records
 * or withdraws an approval.
 */
export function PilotPanel() {
  const { dict, locale } = useI18n()
  const copy = dict.admin.pilot
  const [status, setStatus] = useState<PilotStatus | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      setStatus(await apiRequest<PilotStatus>('/pilot'))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  if (failed) return <ErrorState onRetry={() => void load()} />
  if (!status) return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  const real = status.dataMode === 'real'
  const approval = status.approval
  const rows: [string, string][] = approval
    ? [
        [copy.approvedBy, `${approval.approvedBy}, ${approval.approverRole}`],
        [copy.approvedOn, formatDate(approval.approvedOn, locale)],
        [copy.agreement, approval.agreementRef],
        [copy.legalReview, approval.legalReviewRef],
        [copy.securityReview, approval.securityReviewRef],
        [copy.labelCheck, approval.labelCheckRef],
        [copy.recordedAt, formatDateTime(approval.recordedAt, locale)],
      ]
    : []

  return (
    <div className="max-w-3xl space-y-5" data-testid="pilot-panel">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge tone={real ? 'success' : 'warning'} icon={real ? ShieldCheck : ShieldAlert}>
          {real ? copy.modeReal : copy.modeSynthetic}
        </StatusBadge>
        <p className="text-sm text-muted-foreground">{real ? copy.realBody : copy.syntheticBody}</p>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[14rem_1fr]">
        <dt className="text-muted-foreground">{copy.installation}</dt>
        <dd>{status.installationAllowsRealData ? copy.installationYes : copy.installationNo}</dd>
        <dt className="text-muted-foreground">{copy.universityAccess}</dt>
        <dd className="tabular-nums">
          {status.universityAccessExpiresOn ? formatDate(status.universityAccessExpiresOn, locale) : copy.noEnd}
        </dd>
      </dl>
      <section aria-labelledby="pilot-approval" className="space-y-2">
        <h3 id="pilot-approval" className="text-sm font-semibold">{copy.approvalTitle}</h3>
        {approval ? (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[14rem_1fr]">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words">{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">{copy.noApproval}</p>
        )}
      </section>
      <section aria-labelledby="pilot-checklist" className="space-y-2">
        <h3 id="pilot-checklist" className="text-sm font-semibold">{copy.checklistTitle}</h3>
        <ol className="list-decimal space-y-1 ps-5 text-sm text-muted-foreground">
          {copy.checklist.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </section>
    </div>
  )
}
