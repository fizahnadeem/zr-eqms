// Audits, findings and risks (AUD-1, RSK-1, phase 8) have no backend yet: empty until they do.
import type { AuditEvent, Checklist, Finding, Risk } from '@/features/audits/types'

export async function getAudits(): Promise<AuditEvent[]> {
  return []
}

export async function getChecklists(): Promise<Checklist[]> {
  return []
}

export async function getFindings(): Promise<Finding[]> {
  return []
}

export async function getRisks(): Promise<Risk[]> {
  return []
}
