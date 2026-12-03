'use client'

import type { InsightStatus } from '@/features/dashboard/types'
import { updateAudited } from '../eqms-store'

export function setInsightStatus(id: string, title: string, status: Exclude<InsightStatus, 'open'>) {
  updateAudited(status === 'accepted' ? 'insightAccepted' : 'insightDismissed', title, (current) => ({
    ...current,
    insightStatus: { ...current.insightStatus, [id]: status },
  }))
}

export function completeAction(id: string, title: string) {
  updateAudited('actionCompleted', title, (current) => ({
    ...current,
    completedActions: [...current.completedActions, id],
  }))
}
