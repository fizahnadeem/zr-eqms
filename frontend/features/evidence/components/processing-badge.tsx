'use client'

import { CircleCheck, CircleX, Clock, LoaderCircle, type LucideIcon } from 'lucide-react'
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import type { ProcessingStatus } from '@/features/evidence/types'
import { useI18n } from '@/lib/i18n/i18n-context'

const STYLE: Record<ProcessingStatus, { tone: StatusTone; icon: LucideIcon }> = {
  queued: { tone: 'neutral', icon: Clock },
  processing: { tone: 'brand', icon: LoaderCircle },
  ready: { tone: 'success', icon: CircleCheck },
  failed: { tone: 'danger', icon: CircleX },
}

export function ProcessingBadge({ status }: { status: ProcessingStatus }) {
  const { dict } = useI18n()
  return (
    <StatusBadge tone={STYLE[status].tone} icon={STYLE[status].icon}>
      {dict.evidence.processing[status]}
    </StatusBadge>
  )
}
