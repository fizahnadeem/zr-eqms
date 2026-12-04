import { today } from '@/lib/clock'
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
