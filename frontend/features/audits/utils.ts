import type { StatusTone } from '@/components/shared/status-badge'
import type { ActionStatus, AuditStatus, FindingSeverity, FindingStatus } from './types'

export const SEVERITY_TONE: Record<FindingSeverity, StatusTone> = {
  major: 'danger',
  minor: 'warning',
  observation: 'neutral',
}

export const FINDING_STATUS_TONE: Record<FindingStatus, StatusTone> = {
  open: 'danger',
  actionPlanned: 'warning',
  verifying: 'brand',
  closed: 'success',
}

export const ACTION_STATUS_TONE: Record<ActionStatus, StatusTone> = {
  todo: 'neutral',
  inProgress: 'warning',
  done: 'success',
}

export const AUDIT_STATUS_TONE: Record<AuditStatus, StatusTone> = {
  planned: 'neutral',
  inProgress: 'warning',
  completed: 'success',
}

export const ACTION_STATUSES: ActionStatus[] = ['todo', 'inProgress', 'done']

/** The next audit status the API accepts (planned -> inProgress -> completed). */
export function nextAuditStatus(status: AuditStatus): AuditStatus | null {
  return status === 'planned' ? 'inProgress' : status === 'inProgress' ? 'completed' : null
}

export const EVIDENCE_CODE = /^EV-\d{3,6}$/
