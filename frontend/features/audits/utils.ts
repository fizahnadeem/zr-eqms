import type { StatusTone } from '@/components/shared/status-badge'
import type {
  AuditStatus,
  Finding,
  FindingSeverity,
  FindingStatus,
  Risk,
  RiskLevel,
} from '@/features/audits/types'

export const FINDING_STATUSES: readonly FindingStatus[] = ['open', 'in-progress', 'verified', 'closed']

const AUDIT_STATUS_TONE: Record<AuditStatus, StatusTone> = {
  scheduled: 'brand',
  'in-progress': 'warning',
  closed: 'success',
}

const FINDING_SEVERITY_TONE: Record<FindingSeverity, StatusTone> = {
  minor: 'neutral',
  major: 'warning',
  critical: 'danger',
}

const FINDING_STATUS_TONE: Record<FindingStatus, StatusTone> = {
  open: 'danger',
  'in-progress': 'warning',
  verified: 'brand',
  closed: 'success',
}

const RISK_LEVEL_TONE: Record<RiskLevel, StatusTone> = {
  low: 'success',
  medium: 'warning',
  high: 'danger',
}

export function auditStatusTone(status: AuditStatus): StatusTone {
  return AUDIT_STATUS_TONE[status]
}

export function findingSeverityTone(severity: FindingSeverity): StatusTone {
  return FINDING_SEVERITY_TONE[severity]
}

export function findingStatusTone(status: FindingStatus): StatusTone {
  return FINDING_STATUS_TONE[status]
}

export function riskLevelTone(level: RiskLevel): StatusTone {
  return RISK_LEVEL_TONE[level]
}

/** Likelihood times impact, from 1 to 25. */
export function riskScore(risk: Pick<Risk, 'likelihood' | 'impact'>): number {
  return risk.likelihood * risk.impact
}

export function riskLevel(score: number): RiskLevel {
  if (score >= 15) return 'high'
  if (score >= 8) return 'medium'
  return 'low'
}

export function groupFindingsByStatus(findings: Finding[]): Record<FindingStatus, Finding[]> {
  const groups: Record<FindingStatus, Finding[]> = { open: [], 'in-progress': [], verified: [], closed: [] }
  for (const finding of findings) {
    groups[finding.status].push(finding)
  }
  return groups
}

/** Dates are stored as calendar dates, so they are formatted in UTC to match on server and client. */
export function formatAuditDate(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${isoDate}T00:00:00Z`))
}
