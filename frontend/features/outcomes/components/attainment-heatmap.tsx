import { StatusBadge } from '@/components/shared/status-badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SectionIntro } from '@/features/outcomes/components/outcome-tables'
import type { AttainmentTrendPoint, CourseAttainment, PloOutcome } from '@/features/outcomes/types'
import { averageAttainment } from '@/features/outcomes/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

interface AttainmentHeatmapProps {
  courses: CourseAttainment[]
  plos: PloOutcome[]
  trend: AttainmentTrendPoint[]
}

export function AttainmentHeatmap({ courses, plos, trend }: AttainmentHeatmapProps) {
  const { dict } = useI18n()
  const copy = dict.outcomes.attainment
  const targetAverage = averageAttainment(plos.map((plo) => plo.target))
  const trendAverage = averageAttainment(trend.map((point) => point.attainment))
  const trendBelowTarget = trendAverage < targetAverage

  return (
    <div className="space-y-8">
      <section aria-labelledby="attainment-heatmap-heading" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 id="attainment-heatmap-heading" className="font-medium">
              {copy.title}
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
          </div>
          <p className="text-sm text-muted-foreground">{copy.legend}</p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.course}</TableHead>
                {plos.map((plo) => (
                  <TableHead key={plo.code} className="text-center">
                    {plo.code}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {courses.map((course) => (
                <TableRow key={course.courseCode}>
                  <TableCell>{course.courseCode}</TableCell>
                  {plos.map((plo) => {
                    const value = course.values[plo.code]
                    return (
                      <TableCell key={plo.code} className="text-center">
                        {value === undefined ? (
                          <span className="text-muted-foreground">{'—'}</span>
                        ) : (
                          <StatusBadge tone={value >= plo.target ? 'success' : 'danger'}>{`${value}%`}</StatusBadge>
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

      <section aria-labelledby="attainment-trend-heading" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionIntro title={copy.trend} description={copy.trendDescription} />
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">{copy.average}</span>
            <span className="tabular-nums">{`${trendAverage}%`}</span>
            {trendBelowTarget && <StatusBadge tone="danger">{copy.belowTarget}</StatusBadge>}
          </div>
        </div>
        <ol className="space-y-3">
          {trend.map((point) => (
            <li key={point.term} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-3 text-sm">
              <span className="text-muted-foreground">{point.term}</span>
              <div
                role="progressbar"
                aria-label={`${point.term}: ${point.attainment}%`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={point.attainment}
                className="h-2 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${point.attainment}%` }}
                />
              </div>
              <span className="text-end tabular-nums">{`${point.attainment}%`}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
