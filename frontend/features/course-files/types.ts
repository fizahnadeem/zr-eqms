// Matches api/app/schemas/course_files.py (GET /v1/course-files, GET /v1/course-files/{courseId}).
import type { CourseOffering } from '@/features/outcomes/types'

export type CourseReportStatus = 'empty' | 'drafted' | 'approved'

export type ChecklistKey =
  | 'courseOutline'
  | 'weeklyPlan'
  | 'attendanceRecord'
  | 'assessmentInstruments'
  | 'answerKeys'
  | 'studentWorkSamples'
  | 'resultSheet'
  | 'cloAttainment'
  | 'studentFeedback'
  | 'improvementPlan'

export interface CourseFileSummary {
  /** The course offering's id. */
  id: string
  code: string
  title: string
  term: string
  program: string
  instructor: string
  itemsDone: number
  itemsTotal: number
  requiredRemaining: number
  reportStatus: CourseReportStatus
}

export interface ChecklistItem {
  key: ChecklistKey
  required: boolean
  done: boolean
  doneBy: string | null
  doneAt: string | null
}

export interface CourseFileDetail extends CourseFileSummary {
  items: ChecklistItem[]
  outcomes: CourseOffering
  narrative: string
  sources: string[]
  approvedBy: string | null
  approvedAt: string | null
}

export interface ReportDraft {
  narrative: string
  sources: string[]
}
