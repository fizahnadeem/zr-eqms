'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import { ChecklistProgressBar } from '@/features/course-files/components/course-list'
import type { CourseFile } from '@/features/course-files/types'
import { checklistProgress } from '@/features/course-files/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

interface CourseChecklistProps {
  course: CourseFile
  disabled: boolean
  onToggle: (itemId: string) => void
}

export function CourseChecklist({ course, disabled, onToggle }: CourseChecklistProps) {
  const { dict } = useI18n()
  const copy = dict.courseFiles.detail
  const progress = checklistProgress(course)

  return (
    <section aria-labelledby="course-checklist-heading" className="space-y-4">
      <div className="space-y-1">
        <h3 id="course-checklist-heading" className="font-medium">
          {copy.checklist}
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.checklistDescription}</p>
      </div>
      <ChecklistProgressBar percent={progress.percent} label={copy.checklist} />
      <ul className="space-y-2">
        {course.checklist.map((item) => (
          <li key={item.id} className="flex items-center gap-3 rounded-md border border-border p-3">
            <input
              id={item.id}
              type="checkbox"
              checked={item.done}
              disabled={disabled}
              onChange={() => onToggle(item.id)}
              className="size-4 shrink-0 accent-brand"
            />
            <label htmlFor={item.id} className="flex-1 text-sm">
              {item.label}
            </label>
            <StatusBadge tone={item.required ? 'warning' : 'neutral'}>{item.required ? copy.required : copy.optional}</StatusBadge>
          </li>
        ))}
      </ul>
    </section>
  )
}
