// Initial state of the client store used in demo mode (no backend session). It starts empty: no sample records
// are shipped. Signed in, screens with a backend read the API instead. Outcomes and course files are live-only
// (phase 7), as are self-study, surveys, KPIs, audits and findings (phase 8): they have no demo slice.
import type { CriterionReview } from '@/features/accreditation/types'
import type { AdminUser, AuditEntry } from '@/features/admin/types'
import type { InsightStatus } from '@/features/dashboard/types'
import type { EvidenceItem } from '@/features/evidence/types'
import type { RoleId } from '@/lib/permissions'

export interface DeletionRequest {
  requestedOn: string
  dueBy: string
}

export interface EqmsState {
  role: RoleId
  evidence: EvidenceItem[]
  insightStatus: Record<string, InsightStatus>
  /** Human decisions on AI verdicts keyed by criterion id. */
  reviews: Record<string, CriterionReview>
  completedActions: string[]
  auditLog: AuditEntry[]
  users: AdminUser[]
  deletionRequest: DeletionRequest | null
  notificationsRead: boolean
}

export const seedState: EqmsState = {
  role: 'qaDirector',
  evidence: [],
  insightStatus: {},
  reviews: {},
  completedActions: [],
  auditLog: [],
  users: [],
  deletionRequest: null,
  notificationsRead: false,
}
