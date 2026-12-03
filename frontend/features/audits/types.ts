export type AuditStatus = 'scheduled' | 'in-progress' | 'closed'

export interface AuditEvent {
  id: string
  title: string
  auditor: string
  /** ISO date (YYYY-MM-DD) */
  date: string
  status: AuditStatus
  scope: string
}

export interface ChecklistItem {
  id: string
  label: string
  done: boolean
}

export interface Checklist {
  id: string
  title: string
  owner: string
  items: ChecklistItem[]
}

export type FindingSeverity = 'minor' | 'major' | 'critical'
export type FindingStatus = 'open' | 'in-progress' | 'verified' | 'closed'

export interface TimelineEntry {
  id: string
  /** ISO date (YYYY-MM-DD) */
  date: string
  label: string
}

export interface Finding {
  id: string
  title: string
  severity: FindingSeverity
  status: FindingStatus
  owner: string
  /** ISO date (YYYY-MM-DD) */
  dueDate: string
  /** Sample AI suggestion. A person confirms it before the finding is closed. */
  aiRootCause: string
  timeline: TimelineEntry[]
}

export type RiskLevel = 'low' | 'medium' | 'high'

export interface Risk {
  id: string
  title: string
  /** 1 (rare) to 5 (almost certain) */
  likelihood: number
  /** 1 (negligible) to 5 (severe) */
  impact: number
  owner: string
  mitigation: string
}
