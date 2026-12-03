'use client'

import { CircleCheck, CircleDashed, CircleHelp, CircleX, type LucideIcon } from 'lucide-react'
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import type { CriterionStatus } from '@/features/accreditation/types'
import { useI18n } from '@/lib/i18n/i18n-context'

// Verdict states always show an icon plus a label (5-design.md 5.7).
const STYLE_BY_STATUS: Record<CriterionStatus, { tone: StatusTone; icon: LucideIcon }> = {
  met: { tone: 'success', icon: CircleCheck },
  partial: { tone: 'warning', icon: CircleDashed },
  missing: { tone: 'danger', icon: CircleX },
  unclear: { tone: 'neutral', icon: CircleHelp },
}

export function CriterionStatusBadge({ status }: { status: CriterionStatus }) {
  const { dict } = useI18n()
  const style = STYLE_BY_STATUS[status]
  return (
    <StatusBadge tone={style.tone} icon={style.icon}>
      {dict.common.statuses[status]}
    </StatusBadge>
  )
}
