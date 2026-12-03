import type { ComponentProps } from 'react'
import type { StatusBadge } from '@/components/shared/status-badge'
import type { CommitteeStatus, MinutesStatus, PolicyReviewState } from '@/features/governance/types'
import { today } from '@/lib/clock'
import { formatDate } from '@/lib/format'
import { isLocale } from '@/lib/i18n/types'

export type StatusTone = ComponentProps<typeof StatusBadge>['tone']

const MS_PER_DAY = 86_400_000
const REVIEW_WINDOW_DAYS = 60

/** The demo's reference date, so server and client agree on review states. */
export function todayIsoDate(): string {
  return today()
}

export function policyReviewState(reviewDue: string, referenceDate: string): PolicyReviewState {
  if (reviewDue < referenceDate) return 'overdue'
  const daysUntilDue = (Date.parse(reviewDue) - Date.parse(referenceDate)) / MS_PER_DAY
  return daysUntilDue <= REVIEW_WINDOW_DAYS ? 'reviewDue' : 'current'
}

export function formatGovernanceDate(isoDate: string, locale: string): string {
  return formatDate(isoDate.slice(0, 10), isLocale(locale) ? locale : 'en')
}

export function committeeStatusTone(status: CommitteeStatus): StatusTone {
  return status === 'active' ? 'success' : 'neutral'
}

export function minutesStatusTone(status: MinutesStatus): StatusTone {
  return status === 'approved' ? 'success' : 'neutral'
}

export function policyStateTone(state: PolicyReviewState): StatusTone {
  if (state === 'overdue') return 'danger'
  if (state === 'reviewDue') return 'warning'
  return 'success'
}
