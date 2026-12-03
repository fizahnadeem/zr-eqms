import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { CourseFile } from '@/features/course-files/types'
import { checklistProgress } from '@/features/course-files/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

interface CourseListProps {
  courses: CourseFile[]
  onOpen: (id: string) => void
}

export function CourseList({ courses, onOpen }: CourseListProps) {
  const { dict } = useI18n()
  const copy = dict.courseFiles.list

  return (
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {courses.map((course) => {
        const progress = checklistProgress(course)
        const approved = course.report.status === 'approved'

        return (
          <li key={course.id}>
            <Card className="flex h-full flex-col">
              <CardHeader>
                <p className="font-mono text-xs text-muted-foreground">{course.code}</p>
                <CardTitle className="text-balance">{course.title}</CardTitle>
                <CardDescription>{course.instructor}</CardDescription>
              </CardHeader>
              <CardContent className="mt-auto space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">{copy.progress}</span>
                    <span className="tabular-nums">
                      {copy.checklistCount
                        .replace('{done}', String(progress.done))
                        .replace('{total}', String(progress.total))}
                    </span>
                  </div>
                  <ChecklistProgressBar percent={progress.percent} label={copy.progress} />
                </div>
                <div className="flex min-h-6 items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">{copy.report}</span>
                  {approved && <StatusBadge tone="success">{dict.courseFiles.detail.reportApproved}</StatusBadge>}
                </div>
                <Button className="w-full" variant="outline" onClick={() => onOpen(course.id)}>
                  {copy.open}
                </Button>
              </CardContent>
            </Card>
          </li>
        )
      })}
    </ul>
  )
}

export function ChecklistProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
    >
      <div className="h-full rounded-full bg-brand transition-[width] duration-200" style={{ width: `${percent}%` }} />
    </div>
  )
}
