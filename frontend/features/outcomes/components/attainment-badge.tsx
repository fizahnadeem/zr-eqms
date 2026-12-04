import { StatusBadge } from '@/components/shared/status-badge'
import { formatNumber } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

interface AttainmentBadgeProps {
  value: number | null | undefined
  /** Compared on the server with the exact value; a 69.96 shows as 70.0 and is still below a 70 target. */
  attained: boolean | null | undefined
}

/** An attainment figure with its status in words, never by colour alone. */
export function AttainmentBadge({ value, attained }: AttainmentBadgeProps) {
  const { dict, locale } = useI18n()
  const copy = dict.outcomes
  if (value === null || value === undefined) return <span className="text-sm text-muted-foreground">{copy.noData}</span>
  const figure = `${formatNumber(value, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
  return (
    <StatusBadge tone={attained ? 'success' : 'danger'}>
      <span className="tabular-nums">{figure}</span>
      <span className="sr-only">{`, ${attained ? copy.attained : copy.notAttained}`}</span>
      <span aria-hidden="true">{attained ? ' ✓' : ' ✗'}</span>
    </StatusBadge>
  )
}
