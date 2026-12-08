import type { ComponentProps } from 'react'
import type { StatusBadge } from '@/components/shared/status-badge'
import type { AdminUserStatus } from '@/features/admin/types'
import { addDays, today } from '@/lib/clock'
import { REVIEWER_ACCESS_MAX_DAYS } from '@/lib/constants'
import { formatDateTime } from '@/lib/format'
import { isLocale } from '@/lib/i18n/types'
import type { RoleId } from '@/lib/permissions'

export type StatusTone = ComponentProps<typeof StatusBadge>['tone']

export function formatAdminDateTime(isoDateTime: string, locale: string): string {
  return formatDateTime(isoDateTime, isLocale(locale) ? locale : 'en')
}

export function userStatusTone(status: AdminUserStatus): StatusTone {
  if (status === 'suspended') return 'danger'
  if (status === 'invited') return 'warning'
  return 'success'
}

export type AccessEndProblem = 'past' | 'range' | 'required'

/**
 * Phase 9 rules the API enforces, checked first so the form can say what to fix. `value` is YYYY-MM-DD or ''.
 * An empty value is allowed for a new External Reviewer when `reviewerDefault` (the API applies 30 days).
 */
export function accessEndProblem(value: string, role: RoleId, reviewerDefault: boolean): AccessEndProblem | null {
  const reviewer = role === 'externalReviewer'
  if (!value) return reviewer && !reviewerDefault ? 'required' : null
  if (value < today()) return 'past'
  if (reviewer && value > addDays(today(), REVIEWER_ACCESS_MAX_DAYS)) return 'range'
  return null
}
