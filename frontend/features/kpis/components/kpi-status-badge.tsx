'use client'

import { CircleAlert, CircleCheck, CircleDashed } from 'lucide-react'
import { StatusBadge } from '@/components/shared/status-badge'
import { useI18n } from '@/lib/i18n/i18n-context'

/** The status in words and an icon, never colour alone. */
export function KpiStatusBadge({ onTarget }: { onTarget: boolean | null }) {
  const { dict } = useI18n()
  if (onTarget === null) return <StatusBadge tone="neutral" icon={CircleDashed}>{dict.kpis.status.noData}</StatusBadge>
  return onTarget ? (
    <StatusBadge tone="success" icon={CircleCheck}>{dict.kpis.status.onTarget}</StatusBadge>
  ) : (
    <StatusBadge tone="danger" icon={CircleAlert}>{dict.kpis.status.belowTarget}</StatusBadge>
  )
}
