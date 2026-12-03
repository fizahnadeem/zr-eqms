'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { CourseOutcome } from '@/features/course-files/types'
import { CLO_TARGET_PERCENT } from '@/features/course-files/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function CourseOutcomesTable({ outcomes }: { outcomes: CourseOutcome[] }) {
  const { dict } = useI18n()
  const columns = dict.courseFiles.columns

  return (
    <section aria-labelledby="course-outcomes-heading" className="space-y-3">
      <h3 id="course-outcomes-heading" className="font-medium">
        {dict.courseFiles.detail.outcomes}
      </h3>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{columns.code}</TableHead>
              <TableHead>{columns.description}</TableHead>
              <TableHead className="text-end">{columns.attainment}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {outcomes.map((outcome) => (
              <TableRow key={outcome.code}>
                <TableCell className="font-mono text-xs">{outcome.code}</TableCell>
                <TableCell className="whitespace-normal">{outcome.description}</TableCell>
                <TableCell className="text-end">
                  <StatusBadge tone={outcome.attainment >= CLO_TARGET_PERCENT ? 'success' : 'danger'}>{`${outcome.attainment}%`}</StatusBadge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}
