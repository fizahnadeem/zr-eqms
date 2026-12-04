import type { CourseFileSummary } from './types'

export function checklistPercent(file: Pick<CourseFileSummary, 'itemsDone' | 'itemsTotal'>): number {
  return file.itemsTotal === 0 ? 0 : Math.round((file.itemsDone / file.itemsTotal) * 100)
}
