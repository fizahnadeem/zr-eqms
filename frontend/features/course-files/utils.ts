import type { CourseFile, CourseReport } from './types'

export const CLO_TARGET_PERCENT = 70

export function checklistProgress(course: CourseFile) {
  const done = course.checklist.filter((item) => item.done).length
  const total = course.checklist.length
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) }
}

export function requiredItemsRemaining(course: CourseFile): number {
  return course.checklist.filter((item) => item.required && !item.done).length
}


export function draftCourseReport(course: CourseFile): CourseReport {
  return {
    status: 'drafted',
    narrative: course.outcomes
      .map((outcome) => `${outcome.code}: ${outcome.attainment}% (target ${CLO_TARGET_PERCENT}%)`)
      .join('\n'),
    sources: course.outcomes.map((outcome) => outcome.code),
  }
}
