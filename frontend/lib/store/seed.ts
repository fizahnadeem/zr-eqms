// Initial state of the client store used in demo mode (no backend session). It starts empty: no sample records
// are shipped. Signed in, screens with a backend read the API instead.
import type { CriterionReview, SelfStudySection } from '@/features/accreditation/types'
import type { AdminUser, AuditEntry } from '@/features/admin/types'
import type { CourseFile } from '@/features/course-files/types'
import type { InsightStatus } from '@/features/dashboard/types'
import type { EvidenceItem } from '@/features/evidence/types'
import type { CloOutcome, MarksImportRecord } from '@/features/outcomes/types'
import type { RoleId } from '@/lib/permissions'

export interface DeletionRequest {
  requestedOn: string
  dueBy: string
}

export interface EqmsState {
  role: RoleId
  evidence: EvidenceItem[]
  insightStatus: Record<string, InsightStatus>
  /** Self-study narratives keyed by criterion id. */
  sections: Record<string, SelfStudySection>
  /** Human decisions on AI verdicts keyed by criterion id. */
  reviews: Record<string, CriterionReview>
  completedActions: string[]
  auditLog: AuditEntry[]
  clos: CloOutcome[]
  marksImports: MarksImportRecord[]
  courseFiles: CourseFile[]
  users: AdminUser[]
  deletionRequest: DeletionRequest | null
  notificationsRead: boolean
}

export const seedState: EqmsState = {
  role: 'qaDirector',
  evidence: [],
  insightStatus: {},
  sections: {},
  reviews: {},
  completedActions: [],
  auditLog: [],
  clos: [],
  marksImports: [],
  courseFiles: [],
  users: [],
  deletionRequest: null,
  notificationsRead: false,
}
