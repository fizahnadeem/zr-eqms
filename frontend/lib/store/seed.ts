// Initial state for the client-side mock store. All values are sample data.
import { FRAMEWORKS } from '@/features/accreditation/data'
import { buildSelfStudySections } from '@/features/accreditation/self-study'
import type { CriterionReview, SelfStudySection } from '@/features/accreditation/types'
import { ADMIN_USERS, AUDIT_ENTRIES } from '@/features/admin/data'
import type { AdminUser, AuditEntry } from '@/features/admin/types'
import { COURSE_FILES_SEED } from '@/features/course-files/data'
import type { CourseFile } from '@/features/course-files/types'
import type { InsightStatus } from '@/features/dashboard/types'
import { EVIDENCE_SEED } from '@/features/evidence/data'
import type { EvidenceItem } from '@/features/evidence/types'
import { CLO_OUTCOMES_SEED, MARKS_IMPORTS_SEED } from '@/features/outcomes/data'
import type { CloOutcome, MarksImportRecord } from '@/features/outcomes/types'
import { CAMPUSES, CYCLES, UNIVERSITIES } from '@/lib/org'
import type { RoleId } from '@/lib/permissions'

export interface OrgContext {
  university: string
  campus: string
  cycle: string
}

export interface DeletionRequest {
  requestedOn: string
  dueBy: string
}

export interface EqmsState {
  role: RoleId
  org: OrgContext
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

const SECTION_SEED: Record<string, SelfStudySection> = Object.fromEntries(
  FRAMEWORKS.flatMap((framework) => buildSelfStudySections(framework)).map((section) => [section.key, section]),
)

export const seedState: EqmsState = {
  role: 'qaDirector',
  org: { university: UNIVERSITIES[0], campus: CAMPUSES[0], cycle: CYCLES[0] },
  evidence: EVIDENCE_SEED,
  insightStatus: {},
  sections: SECTION_SEED,
  reviews: {},
  completedActions: [],
  auditLog: AUDIT_ENTRIES,
  clos: CLO_OUTCOMES_SEED,
  marksImports: MARKS_IMPORTS_SEED,
  courseFiles: COURSE_FILES_SEED,
  users: ADMIN_USERS,
  deletionRequest: null,
  notificationsRead: false,
}
