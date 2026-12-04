import type { RoleId } from '@/lib/permissions'

export type AdminUserStatus = 'active' | 'invited' | 'suspended'

export interface AdminUser {
  id: string
  name: string
  email: string
  role: RoleId
  program: string
  status: AdminUserStatus
  lastActive: string
}

/** Every create, update, delete and approval writes one of these (rule 3.4, NFR "every change is audited"). */
export const AUDIT_ACTIONS = [
  'evidenceUploaded',
  'evidenceVersioned',
  'evidenceDeleted',
  'tagAccepted',
  'tagRejected',
  'verdictAccepted',
  'verdictChanged',
  'verdictRejected',
  'sectionSaved',
  'sectionApproved',
  'actionCompleted',
  'insightAccepted',
  'insightDismissed',
  'mappingChanged',
  'marksImported',
  'courseFileUpdated',
  'courseReportApproved',
  'roleChanged',
  'recordsExported',
  'accountSuspended',
  'deletionRequested',
  'universityDeleted',
  // Sign-in and user administration (phase 3, written by the API).
  'signedIn',
  'signedOut',
  'userInvited',
  'accountReactivated',
  // Evidence and standards (phase 4, written by the API).
  'evidenceLinked',
  'frameworkImported',
  'evaluationRequested',
  'verdictReviewed',
  // Outcomes and course files (phase 7, written by the API).
  'programImported',
  'courseReportSaved',
  // Quality operations (phase 8, written by the API).
  'surveyCreated',
  'surveyUpdated',
  'kpiCreated',
  'kpiValueRecorded',
  'auditPlanned',
  'auditUpdated',
  'findingRaised',
  'findingUpdated',
  'actionAdded',
  'actionUpdated',
  'findingClosed',
  'findingReopened',
] as const

export type AuditAction = (typeof AUDIT_ACTIONS)[number]

export interface AuditEntry {
  id: string
  at: string
  actor: string
  action: AuditAction
  target: string
}
