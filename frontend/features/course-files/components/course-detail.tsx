'use client'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CourseChecklist } from '@/features/course-files/components/course-checklist'
import { CourseOutcomesTable } from '@/features/course-files/components/course-outcomes-table'
import { CourseReport } from '@/features/course-files/components/course-report'
import type { CourseFile } from '@/features/course-files/types'
import { useI18n } from '@/lib/i18n/i18n-context'

interface CourseDetailProps {
  course: CourseFile
  canEdit: boolean
  canApprove: boolean
  onChange: (next: CourseFile) => void
  onBack: () => void
}

export function CourseDetail({ course, canEdit, canApprove, onChange, onBack }: CourseDetailProps) {
  const { dict } = useI18n()
  const approved = course.report.status === 'approved'

  function toggleItem(itemId: string) {
    const checklist = course.checklist.map((item) => (item.id === itemId ? { ...item, done: !item.done } : item))
    onChange({ ...course, checklist })
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="font-mono text-xs text-muted-foreground">
              {course.code} · {course.program}
            </p>
            <CardTitle className="text-balance">{course.title}</CardTitle>
            <CardDescription>{course.instructor}</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={onBack}>
            {dict.courseFiles.detail.back}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-8">
        <CourseChecklist course={course} disabled={approved || !canEdit} onToggle={toggleItem} />
        <CourseOutcomesTable outcomes={course.outcomes} />
        <CourseReport key={course.report.status} course={course} canEdit={canEdit} canApprove={canApprove} onChange={onChange} />
      </CardContent>
    </Card>
  )
}
