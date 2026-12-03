// Pure filter and sort helpers for the Evidence Library table.
import { expiryStateOf, pendingTagCount } from '@/features/evidence/utils'
import type { EvidenceItem, EvidenceType, ExpiryState } from './types'

export type ExpiryFilter = 'all' | Exclude<ExpiryState, 'valid'>

export interface EvidenceQuery {
  search: string
  type: EvidenceType | 'all'
  program: string
  expiry: ExpiryFilter
  pendingOnly: boolean
}

export const DEFAULT_EVIDENCE_QUERY: EvidenceQuery = {
  search: '',
  type: 'all',
  program: 'all',
  expiry: 'all',
  pendingOnly: false,
}

export function hasActiveFilters(query: EvidenceQuery): boolean {
  return JSON.stringify(query) !== JSON.stringify(DEFAULT_EVIDENCE_QUERY)
}

export function filterEvidence(items: EvidenceItem[], query: EvidenceQuery): EvidenceItem[] {
  const term = query.search.trim().toLowerCase()
  return items.filter((item) => {
    if (term && !`${item.id} ${item.title} ${item.fileName} ${item.owner}`.toLowerCase().includes(term)) {
      return false
    }
    if (query.type !== 'all' && item.type !== query.type) return false
    if (query.program !== 'all' && item.program !== query.program) return false
    if (query.expiry !== 'all' && expiryStateOf(item) !== query.expiry) return false
    if (query.pendingOnly && pendingTagCount(item) === 0) return false
    return true
  })
}

export type SortKey = 'id' | 'title' | 'expiry' | 'uploadedAt'

export interface SortState {
  key: SortKey
  direction: 'asc' | 'desc'
}

function compareByKey(a: EvidenceItem, b: EvidenceItem, key: SortKey): number {
  switch (key) {
    case 'id':
      return a.id.localeCompare(b.id)
    case 'title':
      return a.title.localeCompare(b.title)
    case 'expiry':
      // Items without expiry sort last in both directions' ascending order.
      return (a.expiresOn ?? '9999-12-31').localeCompare(b.expiresOn ?? '9999-12-31')
    case 'uploadedAt':
      return a.uploadedAt.localeCompare(b.uploadedAt)
  }
}

export function sortEvidence(items: EvidenceItem[], sort: SortState): EvidenceItem[] {
  const direction = sort.direction === 'asc' ? 1 : -1
  return [...items].sort((a, b) => direction * compareByKey(a, b, sort.key))
}
