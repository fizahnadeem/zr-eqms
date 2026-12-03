export type CourseReportStatus = 'empty' | 'drafted' | 'approved'

export interface ChecklistItem {
  id: string
  label: string
  required: boolean
  done: boolean
}

export interface CourseOutcome {
  code: string
  description: string
  attainment: number
}

export interface CourseReport {
  status: CourseReportStatus
  narrative: string
  sources: string[]
}

export interface CourseFile {
  id: string
  code: string
  title: string
  program: string
  instructor: string
  checklist: ChecklistItem[]
  outcomes: CourseOutcome[]
  report: CourseReport
}
