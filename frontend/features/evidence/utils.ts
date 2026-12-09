import { today } from '@/lib/clock'
import type { ProgramSummary } from '@/features/outcomes/types'
import { EXPIRY_WINDOW_DAYS } from '@/lib/constants'
import { daysBetween } from '@/lib/format'
import type { EvidenceItem, ExpiryState } from '@/features/evidence/types'

export function daysUntilExpiry(item: EvidenceItem): number | null {
  return item.expiresOn ? daysBetween(today(), item.expiresOn) : null
}

export function expiryStateOf(item: EvidenceItem): ExpiryState {
  const days = daysUntilExpiry(item)
  if (days === null) return 'none'
  if (days < 0) return 'expired'
  if (days <= EXPIRY_WINDOW_DAYS) return 'expiring'
  return 'valid'
}

export function acceptedTagCount(item: EvidenceItem): number {
  return item.tags.filter((tag) => tag.status === 'accepted').length
}

export function pendingTagCount(item: EvidenceItem): number {
  return item.tags.filter((tag) => tag.status === 'suggested').length
}

/**
 * Phase 11, role scoping: the record is filed under a programme when the typed programme is exactly the code or
 * name of one the caller sees (GET /v1/programs lists only those). Otherwise it is university-wide.
 */
export function matchProgramId(typed: string, programs: ProgramSummary[]): string | null {
  const wanted = typed.trim().toLowerCase()
  if (!wanted) return null
  const found = programs.filter((p) => p.code.toLowerCase() === wanted || p.name.toLowerCase() === wanted)
  return found.length === 1 ? found[0].id : null
}
