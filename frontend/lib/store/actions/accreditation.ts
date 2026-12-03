'use client'

import type { CriterionStatus, ReviewDecision } from '@/features/accreditation/types'
import { nowIso, today } from '@/lib/clock'
import { updateAudited } from '../eqms-store'

const VERDICT_ACTION = {
  accepted: 'verdictAccepted',
  changed: 'verdictChanged',
  rejected: 'verdictRejected',
} as const

export function reviewVerdict(criterionId: string, decision: ReviewDecision, finalStatus: CriterionStatus, note: string) {
  updateAudited(VERDICT_ACTION[decision], `${criterionId}: ${finalStatus}`, (current) => ({
    ...current,
    reviews: {
      ...current.reviews,
      [criterionId]: { criterionId, decision, finalStatus, note, reviewer: current.role, at: nowIso() },
    },
  }))
}

export function saveSection(key: string, content: string, approve: boolean) {
  updateAudited(approve ? 'sectionApproved' : 'sectionSaved', key, (current) => ({
    ...current,
    sections: {
      ...current.sections,
      [key]: { key, content, status: approve ? 'approved' : 'draft', updatedAt: today() },
    },
  }))
}
