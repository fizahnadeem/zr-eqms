// Audits, findings and corrective actions (AUD-1, phase 8): shapes of the API in api/app/schemas/quality.py.
export type AuditKind = 'internal' | 'external'
export type AuditStatus = 'planned' | 'inProgress' | 'completed'
export type FindingSource = 'audit' | 'kpi' | 'survey'
export type FindingSeverity = 'major' | 'minor' | 'observation'
export type FindingStatus = 'open' | 'actionPlanned' | 'verifying' | 'closed'
export type ActionStatus = 'todo' | 'inProgress' | 'done'
export type FindingEventKind =
  | 'raised'
  | 'rootCause'
  | 'severity'
  | 'actionAdded'
  | 'actionUpdated'
  | 'kpiMeasured'
  | 'closed'
  | 'reopened'

export interface QualityAudit {
  id: string
  title: string
  scope: string
  kind: AuditKind
  plannedOn: string
  leadName: string
  /** Phase 11: the programme audited, or null for a university-wide audit. */
  programId?: string | null
  status: AuditStatus
  findings: number
  openFindings: number
}

export interface AuditInput {
  title: string
  scope: string
  kind: AuditKind
  plannedOn: string
  leadName: string
  programId?: string | null
}

export interface CorrectiveAction {
  id: string
  findingId: string
  findingCode: string
  title: string
  ownerName: string
  /** Phase 11: the owner's account, when linked (reminder emails). */
  ownerId?: string | null
  dueOn: string
  status: ActionStatus
  evidenceCode: string | null
  completionNote: string
  completedBy: string | null
  completedAt: string | null
  overdue: boolean
}

export interface FindingEvent {
  kind: FindingEventKind
  detail: Record<string, string | number | boolean | null>
  actor: string
  at: string
}

export interface FindingSourceInfo {
  type: FindingSource
  id: string
  label: string
  /** KPI findings only: where the KPI stands now, for the effectiveness check before closing. */
  target: number | null
  latest: number | null
  onTarget: boolean | null
  measuredSinceRaised: boolean | null
}

export interface FindingDetail {
  id: string
  code: string
  severity: FindingSeverity
  statement: string
  status: FindingStatus
  source: FindingSourceInfo
  rootCause: string
  verificationNote: string
  raisedBy: string
  createdAt: string
  closedBy: string | null
  closedAt: string | null
  actions: CorrectiveAction[]
  events: FindingEvent[]
}

export interface FindingSummary {
  id: string
  code: string
  severity: FindingSeverity
  statement: string
  status: FindingStatus
  source: FindingSource
  sourceLabel: string
  actionsDone: number
  actionsTotal: number
  createdAt: string
}

export interface FindingInput {
  source: FindingSource
  sourceId: string
  severity: FindingSeverity
  statement: string
}

/** Phase 11: an account that can own a corrective action (GET /v1/action-owners). */
export interface OwnerOption {
  id: string
  name: string
}

export interface ActionInput {
  title: string
  dueOn: string
  /** A linked account; its name becomes the label and it gets reminder emails. */
  ownerId?: string
  /** A typed name for someone without an account. */
  ownerName?: string
}
