import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AttainmentBadge } from '@/features/outcomes/components/attainment-badge'
import type { CourseOffering } from '@/features/outcomes/types'
import { useI18n } from '@/lib/i18n/i18n-context'

/** The course's CLO attainment, as calculated on the server from the imported marks. */
export function CourseOutcomesTable({ outcomes }: { outcomes: CourseOffering }) {
  const { dict } = useI18n()
  const copy = dict.courseFiles

  return (
    <section aria-labelledby="course-outcomes-heading" className="space-y-3">
      <div className="space-y-1">
        <h3 id="course-outcomes-heading" className="font-medium">
          {copy.detail.outcomes}
        </h3>
        <p className="text-sm text-muted-foreground">{outcomes.lastImport ? copy.detail.outcomesDescription : copy.detail.noMarks}</p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.columns.code}</TableHead>
              <TableHead>{copy.columns.description}</TableHead>
              <TableHead className="text-end">{copy.columns.target}</TableHead>
              <TableHead className="text-end">{copy.columns.students}</TableHead>
              <TableHead className="text-end">{copy.columns.attainment}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {outcomes.clos.map((clo) => (
              <TableRow key={clo.id}>
                <TableCell className="font-mono text-xs">{clo.code}</TableCell>
                <TableCell className="min-w-56 whitespace-normal">{clo.statement}</TableCell>
                <TableCell className="text-end tabular-nums">{`${clo.target}%`}</TableCell>
                <TableCell className="text-end tabular-nums">{clo.students}</TableCell>
                <TableCell className="text-end">
                  <AttainmentBadge value={clo.attainment} attained={clo.attained} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}
