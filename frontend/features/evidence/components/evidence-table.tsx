'use client'

import { EmptyState } from '@/components/shared/empty-state'
import { StatusBadge } from '@/components/shared/status-badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { EXPIRY_TONE } from '@/features/evidence/components/evidence-detail'
import { ProcessingBadge } from '@/features/evidence/components/processing-badge'
import type { EvidenceItem } from '@/features/evidence/types'
import { expiryStateOf, pendingTagCount } from '@/features/evidence/utils'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

interface EvidenceTableProps {
  items: EvidenceItem[]
  /** True when the library has documents but the filters hide them all. */
  filtered?: boolean
  selectedId: string | null
  onSelect: (id: string) => void
}

export function EvidenceTable({ items, filtered = false, selectedId, onSelect }: EvidenceTableProps) {
  const { dict, format, locale } = useI18n()
  const columns = dict.evidence.columns

  if (items.length === 0) return <EmptyState title={filtered ? dict.evidence.noMatches : dict.evidence.empty} />

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <Table aria-label={dict.evidence.table}>
        <TableHeader>
          <TableRow>
            <TableHead>{columns.code}</TableHead>
            <TableHead>{columns.title}</TableHead>
            <TableHead>{columns.type}</TableHead>
            <TableHead>{columns.processing}</TableHead>
            <TableHead className="text-end">{columns.version}</TableHead>
            <TableHead>{columns.expiry}</TableHead>
            <TableHead>{columns.tags}</TableHead>
            <TableHead>{columns.uploaded}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => {
            const state = expiryStateOf(item)
            const pending = pendingTagCount(item)
            const latestVersion = Math.max(...item.versions.map((version) => version.version))
            const isSelected = item.id === selectedId
            return (
              <TableRow key={item.id} data-state={isSelected ? 'selected' : undefined}>
                <TableCell className="font-mono text-xs">{item.id}</TableCell>
                <TableCell className="min-w-48 whitespace-normal">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelect(item.id)}
                    className="rounded-sm text-start font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {item.title}
                  </button>
                </TableCell>
                <TableCell>{dict.evidence.types[item.type]}</TableCell>
                <TableCell>
                  <ProcessingBadge status={item.processing} />
                </TableCell>
                <TableCell className="text-end tabular-nums">{latestVersion}</TableCell>
                <TableCell>
                  <StatusBadge tone={EXPIRY_TONE[state]}>{dict.evidence.status[state]}</StatusBadge>
                </TableCell>
                <TableCell>
                  {pending > 0 ? (
                    <StatusBadge tone="warning">{format(dict.evidence.tags.pendingCount, { count: pending })}</StatusBadge>
                  ) : (
                    <span className="text-sm text-muted-foreground">{dict.evidence.filters.tagsNone}</span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">{formatDate(item.uploadedAt, locale)}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
