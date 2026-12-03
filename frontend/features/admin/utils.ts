import type { ComponentProps } from 'react'
import type { StatusBadge } from '@/components/shared/status-badge'
import type { AdminUserStatus } from '@/features/admin/types'
import { formatDateTime } from '@/lib/format'
import { isLocale } from '@/lib/i18n/types'

export type StatusTone = ComponentProps<typeof StatusBadge>['tone']

export function formatAdminDateTime(isoDateTime: string, locale: string): string {
  return formatDateTime(isoDateTime, isLocale(locale) ? locale : 'en')
}

export function userStatusTone(status: AdminUserStatus): StatusTone {
  if (status === 'suspended') return 'danger'
  if (status === 'invited') return 'warning'
  return 'success'
}
