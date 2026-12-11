'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { NativeSelect } from '@/components/shared/native-select'
import type { CourseOffering, InstructorOption } from '@/features/outcomes/types'
import { apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

interface InstructorsPanelProps {
  courses: CourseOffering[]
  /** Review right: QA Director, Dean, Programme Coordinator. Others see the instructors, read-only. */
  canAssign: boolean
  onAssign: (courseId: string, userId: string | null) => Promise<void>
}

/** Phase 11, role scoping: each course linked to the account that teaches it (GET /v1/instructors). */
export function InstructorsPanel({ courses, canAssign, onAssign }: InstructorsPanelProps) {
  const { dict, format } = useI18n()
  const copy = dict.outcomes.instructors
  const [options, setOptions] = useState<InstructorOption[] | null>(canAssign ? null : [])
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!canAssign) return
    try {
      setOptions(await apiRequest<InstructorOption[]>('/instructors'))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [canAssign])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  if (courses.length === 0) return <EmptyState title={dict.outcomes.empty.title} />
  if (failed) return <ErrorState onRetry={() => void load()} />
  if (options === null) return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  async function assign(course: CourseOffering, userId: string) {
    setSaving(course.id)
    try {
      await onAssign(course.id, userId || null)
      toast.success(format(copy.saved, { course: course.code }))
    } catch {
      toast.error(copy.failed)
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="space-y-3" data-testid="instructors-panel">
      <p className="text-sm text-muted-foreground">{canAssign ? copy.description : copy.readOnly}</p>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {courses.map((course) => {
          const linked = options.find((o) => o.id === course.instructorId)
          return (
            <li key={course.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0 text-sm">
                <p className="font-medium">
                  <span className="font-mono">{course.code}</span> · {course.title}
                </p>
                {course.instructor && !linked && (
                  <p className="text-xs text-muted-foreground">{format(copy.importedName, { name: course.instructor })}</p>
                )}
              </div>
              {canAssign ? (
                <NativeSelect
                  aria-label={format(copy.choose, { course: course.code })}
                  className="h-8 w-60"
                  value={course.instructorId ?? ''}
                  disabled={saving === course.id}
                  onChange={(event) => void assign(course, event.target.value)}
                >
                  <option value="">{copy.none}</option>
                  {options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </NativeSelect>
              ) : (
                <span className="text-sm">{course.instructor || copy.none}</span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
