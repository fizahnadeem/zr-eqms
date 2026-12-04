import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AttainmentBadge } from '@/features/outcomes/components/attainment-badge'
import { SectionIntro } from '@/features/outcomes/components/outcome-tables'
import type { CourseOffering, PloOutcome, TrendPoint } from '@/features/outcomes/types'
import { useI18n } from '@/lib/i18n/i18n-context'

interface AttainmentViewProps {
  courses: CourseOffering[]
  plos: PloOutcome[]
  trend: TrendPoint[]
}

/** Course-by-PLO attainment against each PLO's target, and the trend by term (rules R5 and R8). */
export function AttainmentView({ courses, plos, trend }: AttainmentViewProps) {
  const { dict } = useI18n()
  const copy = dict.outcomes.attainment

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <SectionIntro title={copy.title} description={copy.description} />
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.course}</TableHead>
                {plos.map((plo) => (
                  <TableHead key={plo.code} className="text-center">
                    {`${plo.code} (${plo.target}%)`}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {courses.map((course) => (
                <TableRow key={course.id}>
                  <TableCell className="whitespace-nowrap">
                    <span className="font-mono text-xs">{course.code}</span>
                    <span className="block text-xs text-muted-foreground">{course.term}</span>
                  </TableCell>
                  {plos.map((plo) => {
                    const value = course.ploAttainment[plo.code]
                    return (
                      <TableCell key={plo.code} className="text-center">
                        {value === undefined ? (
                          <span className="text-muted-foreground" aria-label={dict.outcomes.noData}>
                            {'—'}
                          </span>
                        ) : (
                          <AttainmentBadge value={value} attained={value >= plo.target} />
                        )}
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-4">
        <SectionIntro title={copy.trend} description={copy.trendDescription} />
        {trend.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noTrend}</p>
        ) : (
          <ol className="space-y-3" aria-label={copy.trend}>
            {trend.map((point) => (
              <li key={point.term} className="grid grid-cols-[minmax(6rem,10rem)_1fr_4rem] items-center gap-3 text-sm">
                <span className="text-muted-foreground">{point.term}</span>
                <div
                  role="progressbar"
                  aria-label={`${point.term}: ${point.attainment}%`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={point.attainment}
                  className="h-2 overflow-hidden rounded-full bg-muted"
                >
                  <div className="h-full rounded-full bg-brand" style={{ width: `${point.attainment}%` }} />
                </div>
                <span className="text-end tabular-nums">{`${point.attainment.toFixed(1)}%`}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}
