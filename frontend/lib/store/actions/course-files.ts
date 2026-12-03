'use client'

import type { CourseFile } from '@/features/course-files/types'
import { updateAudited } from '../eqms-store'

export function updateCourseFile(next: CourseFile) {
  const action = next.report.status === 'approved' ? 'courseReportApproved' : 'courseFileUpdated'
  updateAudited(action, `${next.code} ${next.title}`, (current) => ({
    ...current,
    courseFiles: current.courseFiles.map((course) => (course.id === next.id ? next : course)),
  }))
}
