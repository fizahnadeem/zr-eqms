import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { CourseFileSummary, CourseReportStatus } from '@/features/course-files/types'
import { checklistPercent } from '@/features/course-files/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export const REPORT_TONE: Record<CourseReportStatus, StatusTone> = { empty: 'neutral', drafted: 'warning', approved: 'success' }

interface CourseListProps {
  files: CourseFileSummary[]
  onOpen: (id: string) => void
}

export function CourseList({ files, onOpen }: CourseListProps) {
  const { dict, format } = useI18n()
  const copy = dict.courseFiles.list

  return (
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label={copy.title}>
      {files.map((file) => (
        <li key={file.id}>
          <Card className="flex h-full flex-col">
            <CardHeader>
              <p className="font-mono text-xs text-muted-foreground">{`${file.code} · ${file.term} · ${file.program}`}</p>
              <CardTitle className="text-balance">{file.title}</CardTitle>
              <CardDescription>{file.instructor}</CardDescription>
            </CardHeader>
            <CardContent className="mt-auto space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">{copy.progress}</span>
                  <span className="tabular-nums">{format(copy.checklistCount, { done: file.itemsDone, total: file.itemsTotal })}</span>
                </div>
                <ChecklistProgressBar percent={checklistPercent(file)} label={`${file.code} ${copy.progress}`} />
                {file.requiredRemaining > 0 && (
                  <p className="text-xs text-muted-foreground">{format(copy.requiredLeft, { count: file.requiredRemaining })}</p>
                )}
              </div>
              <div className="flex min-h-6 items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{copy.report}</span>
                <StatusBadge tone={REPORT_TONE[file.reportStatus]}>{dict.courseFiles.status[file.reportStatus]}</StatusBadge>
              </div>
              <Button className="w-full" variant="outline" onClick={() => onOpen(file.id)} aria-label={`${copy.open}: ${file.code} ${file.term}`}>
                {copy.open}
              </Button>
            </CardContent>
          </Card>
        </li>
      ))}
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
