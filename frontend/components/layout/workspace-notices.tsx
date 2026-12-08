'use client'

import { Clock, ShieldAlert } from 'lucide-react'
import { useSession } from '@/features/auth/session-context'
import { addDays, lastDayBefore, today } from '@/lib/clock'
import { ACCESS_WARNING_DAYS } from '@/lib/constants'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/**
 * Notices on every signed-in screen (phase 9): the workspace holds synthetic data only until the university is
 * approved for real data (not dismissible: it is the visible half of the legal gate), and access that ends soon.
 */
export function WorkspaceNotices() {
  const { dict, format, locale } = useI18n()
  const session = useSession()
  if (!session) return null
  const copy = dict.shell.notices
  const lastDay = session.accessExpiresAt ? lastDayBefore(session.accessExpiresAt) : null
  const endingSoon = lastDay !== null && lastDay <= addDays(today(), ACCESS_WARNING_DAYS)
  const synthetic = session.dataMode !== 'real'
  if (!synthetic && !endingSoon) return null

  return (
    <div className="space-y-px border-b border-border text-sm print:hidden">
      {synthetic && (
        <p role="note" className="flex items-center gap-2 bg-warning-subtle px-4 py-2 sm:px-6 lg:px-8" data-testid="synthetic-data-banner">
          <ShieldAlert aria-hidden="true" className="size-4 shrink-0" />
          <span>{copy.synthetic}</span>
        </p>
      )}
      {endingSoon && lastDay && (
        <p role="note" className="flex items-center gap-2 bg-muted px-4 py-2 sm:px-6 lg:px-8" data-testid="access-ending-banner">
          <Clock aria-hidden="true" className="size-4 shrink-0" />
          <span>{format(copy.accessEnding, { date: formatDate(lastDay, locale) })}</span>
        </p>
      )}
    </div>
  )
}
