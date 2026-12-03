'use client'

import { useState } from 'react'
import { CourseDetail } from '@/features/course-files/components/course-detail'
import { CourseList } from '@/features/course-files/components/course-list'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { updateCourseFile } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'

export function CourseFilesView() {
  const { dict } = useI18n()
  const { canEdit, canApprove } = usePermissions()
  const courses = useEqmsStore((state) => state.courseFiles)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = courses.find((course) => course.id === selectedId) ?? null

  if (courses.length === 0) {
    return <p className="text-sm text-muted-foreground">{dict.courseFiles.emptyCourses}</p>
  }

  if (selected) {
    return (
      <div className="space-y-4">
        {!canEdit && <ReadOnlyNotice message={dict.courseFiles.detail.readOnly} />}
        <CourseDetail
          key={selected.id}
          course={selected}
          canEdit={canEdit}
          canApprove={canApprove}
          onChange={updateCourseFile}
          onBack={() => setSelectedId(null)}
        />
      </div>
    )
  }

  return <CourseList courses={courses} onOpen={setSelectedId} />
}
