// Service functions return sample data. Replace their bodies with API calls when the backend exists.
import { AUDITS, CHECKLISTS, FINDINGS, RISKS } from '@/features/audits/data'
import type { AuditEvent, Checklist, Finding, Risk } from '@/features/audits/types'

export async function getAudits(): Promise<AuditEvent[]> {
  return AUDITS
}

export async function getChecklists(): Promise<Checklist[]> {
  return CHECKLISTS
}

export async function getFindings(): Promise<Finding[]> {
  return FINDINGS
}

export async function getRisks(): Promise<Risk[]> {
  return RISKS
}
