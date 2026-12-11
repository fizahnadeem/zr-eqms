'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import { ChecklistEvidence } from '@/features/course-files/components/checklist-evidence'
import { ChecklistProgressBar } from '@/features/course-files/components/course-list'
import type { CourseFileDetail } from '@/features/course-files/types'
import { checklistPercent } from '@/features/course-files/utils'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

interface CourseChecklistProps {
  file: CourseFileDetail
  disabled: boolean
  onToggle: (key: string, done: boolean) => void
  /** Phase 11: link the evidence record that shows an item. */
  onEvidence?: (key: string, code: string) => Promise<void>
}

export function CourseChecklist({ file, disabled, onToggle, onEvidence }: CourseChecklistProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.courseFiles.detail

  return (
    <section aria-labelledby="course-checklist-heading" className="space-y-4">
      <div className="space-y-1">
        <h3 id="course-checklist-heading" className="font-medium">
          {copy.checklist}
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.checklistDescription}</p>
      </div>
      <ChecklistProgressBar percent={checklistPercent(file)} label={copy.checklist} />
      <ul className="space-y-2">
        {file.items.map((item) => {
          const id = `checklist-${item.key}`
          return (
            <li key={item.key} className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3">
              <input
                id={id}
                type="checkbox"
                checked={item.done}
                disabled={disabled}
                onChange={(event) => onToggle(item.key, event.target.checked)}
                className="size-4 shrink-0 accent-brand"
              />
              <label htmlFor={id} className="min-w-0 flex-1 text-sm">
                {dict.courseFiles.items[item.key]}
                {item.done && item.doneBy && item.doneAt && (
                  <span className="block text-xs text-muted-foreground">
                    {format(copy.doneBy, { name: item.doneBy, date: formatDate(item.doneAt.slice(0, 10), locale) })}
                  </span>
                )}
              </label>
              {onEvidence && (
                <ChecklistEvidence
                  key={item.evidenceCode ?? ''}
                  itemKey={item.key}
                  itemLabel={dict.courseFiles.items[item.key]}
                  code={item.evidenceCode}
                  disabled={disabled}
                  onSave={onEvidence}
                />
              )}
              <StatusBadge tone={item.required ? 'warning' : 'neutral'}>{item.required ? copy.required : copy.optional}</StatusBadge>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
