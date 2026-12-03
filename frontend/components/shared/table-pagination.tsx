'use client'

import { Button } from '@/components/ui/button'
import { useI18n } from '@/lib/i18n/i18n-context'

interface TablePaginationProps {
  page: number
  pageCount: number
  total: number
  pageSize: number
  onPageChange: (page: number) => void
}

export function TablePagination({ page, pageCount, total, pageSize, onPageChange }: TablePaginationProps) {
  const { dict, format } = useI18n()
  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)

  return (
    <nav aria-label={format(dict.common.pagination.page, { page, pages: pageCount })} className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <p className="tabular-nums">{format(dict.common.pagination.showing, { from, to, total })}</p>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          {dict.common.pagination.previous}
        </Button>
        <span className="tabular-nums">{format(dict.common.pagination.page, { page, pages: pageCount })}</span>
        <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>
          {dict.common.pagination.next}
        </Button>
      </div>
    </nav>
  )
}
