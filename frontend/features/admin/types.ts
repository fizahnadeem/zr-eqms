import type { PlanCode, PlanFeature } from '@/features/auth/types'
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
  /** Last day of access (UTC), or null for no end (phase 9). */
  accessExpiresOn: string | null
  accessExpired: boolean
  /** Linked to a university sign-in account (AUTH-3). An administrator can clear the link. */
  ssoLinked?: boolean
  /** A Dean's college (phase 11, role scoping), or null. */
  collegeId?: string | null
  /** A Programme Coordinator's programmes (phase 11, role scoping). */
  programIds?: string[]
}

/** A college, which a Dean's scope follows (phase 11, GET /v1/colleges). */
export interface College {
  id: string
  code: string
  name: string
  programIds: string[]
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
  // Pilot readiness (phase 9, written by the API and operator commands).
  'accessChanged',
  'universityAccessChanged',
  'realDataApproved',
  'realDataRevoked',
  // Regulators by region (phase 10, REG-1, written by the Super Admin console and operator commands).
  'platformSignedIn',
  'platformSignedOut',
  'regulatorAdded',
  'regulatorUpdated',
  'regulatorDocumentAdded',
  'frameworkTemplateImported',
  'universityCreated',
  'regulatorAllocated',
  'regulatorRemoved',
  'frameworkActivated',
  'frameworkDeactivated',
  // Plans and invoices (phase 10, COM-1, written by the Super Admin console).
  'planChanged',
  'invoiceCreated',
  'invoiceSent',
  'invoicePaid',
  'invoiceVoided',
  // Academics (phase 10, ACD-1).
  'curriculumCreated',
  'curriculumUpdated',
  'curriculumDeleted',
  'curriculumSubmitted',
  'curriculumStepApproved',
  'curriculumApproved',
  'curriculumReturned',
  'questionAdded',
  'questionUpdated',
  'questionReviewed',
  'questionApproved',
  'questionDeleted',
  'rubricSaved',
  'rubricDeleted',
  'facultyProfileUpdated',
  'workloadLimitChanged',
  // Governance and vendors (phase 10, GOV-1).
  'committeeCreated',
  'committeeUpdated',
  'committeeDeleted',
  'committeePublished',
  'committeeUnpublished',
  'memberAdded',
  'memberRemoved',
  'meetingCreated',
  'minutesSaved',
  'minutesApproved',
  'meetingDeleted',
  'meetingActionAdded',
  'meetingActionUpdated',
  'meetingActionDone',
  'policyCreated',
  'policyUpdated',
  'policyDeleted',
  'policyVersionDrafted',
  'policyVersionApproved',
  'policyPublished',
  'policyUnpublished',
  'decisionRecorded',
  'decisionUpdated',
  'vendorAdded',
  'vendorUpdated',
  'vendorRemoved',
  'transparencyChanged',
  // Single sign-on and encrypted secrets (phase 10, AUTH-3).
  'encryptionKeyRotated',
  'ssoConfigured',
  'ssoSecretChanged',
  'ssoModeChanged',
  'ssoRemoved',
  'ssoSignInRefused',
  'ssoEmailMismatch',
  'ssoLinkCleared',
  // Role scoping (phase 11, AUTH-2).
  'collegeCreated',
  'collegeUpdated',
  'collegeDeleted',
  'programCollegeChanged',
  'scopeChanged',
  'instructorAssigned',
  // Privacy (phase 11, slice 2).
  'personalDataExported',
  'notificationPreferencesChanged',
  'dataExported',
  // Workflow completions (phase 11, slice 5).
  'kpiUpdated',
  'kpiRetired',
  'kpiRestored',
  'courseFileReopened',
  'outcomeEdited',
  'termSaved',
  'termDeleted',
  // Risk register (phase 11, slice 7).
  'riskAdded',
  'riskUpdated',
  'riskFindingLinked',
  'riskFindingUnlinked',
  // Strategy (phase 11, slice 7).
  'goalAdded',
  'goalUpdated',
  'goalKpiLinked',
  'goalKpiUnlinked',
  'reportSaved',
  'reportDeleted',
  'workflowTemplateSaved',
  'workflowStarted',
  'workflowStepDecided',
  'workflowCancelled',
  'moodleConnected',
  'moodleDisconnected',
  'moodleCourseLinked',
  'moodleCourseUnlinked',
  'attendanceImported',
] as const

export type AuditAction = (typeof AUDIT_ACTIONS)[number]

export interface AuditEntry {
  id: string
  at: string
  actor: string
  action: AuditAction
  target: string
  /** Phase 11: the kind of record (user, document, finding…); empty in demo mode. */
  targetType?: string
}

/** Phase 9 legal gate, as GET /v1/pilot returns it. */
export interface PilotStatus {
  dataMode: 'synthetic' | 'real'
  installationAllowsRealData: boolean
  /** Last day anyone of the university can sign in (UTC), or null. */
  universityAccessExpiresOn: string | null
  approval: {
    approvedBy: string
    approverRole: string
    approvedOn: string
    agreementRef: string
    legalReviewRef: string
    securityReviewRef: string
    labelCheckRef: string
    recordedAt: string
  } | null
}

/** GET /v1/plan (phase 10, COM-1): the university's plan, usage and sent invoices. */
export interface Invoice {
  id: string
  number: string
  plan: PlanCode
  periodStart: string
  periodEnd: string
  /** A decimal string, e.g. "1250.50". */
  amount: string
  currency: string
  status: 'draft' | 'sent' | 'paid' | 'void'
  dueOn: string | null
  issuedOn: string | null
  paidOn: string | null
  notes: string
}

export interface MyPlan {
  plan: PlanCode
  renewsOn: string | null
  features: PlanFeature[]
  limits: { maxUsers: number | null; storageGb: number }
  usage: { users: number; storageBytes: number }
  invoices: Invoice[]
  contactEmail: string
}
