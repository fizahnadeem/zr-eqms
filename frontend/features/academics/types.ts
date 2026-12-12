// Matches api/app/schemas/academics.py (ACD-1, phase 10).
import type { BloomLevel } from '@/features/outcomes/types'

export type { BloomLevel }
export type CurriculumStatus = 'draft' | 'submitted' | 'approved'
export type QuestionStatus = 'draft' | 'reviewed' | 'approved'
export type ResearchKind = 'journal' | 'conference' | 'book' | 'chapter' | 'patent' | 'other'
export type WarningFlag = 'failedCourse' | 'missedAssessment' | 'fallingMarks' | 'lowAttendance' | 'inactive'
export type WarningLevel = 'low' | 'medium' | 'high'

export const RESEARCH_KINDS: readonly ResearchKind[] = ['journal', 'conference', 'book', 'chapter', 'patent', 'other']

export interface CurriculumStep {
  name: string
  done: boolean
  doneBy: string | null
  doneAt: string | null
}

export interface CurriculumVersion {
  id: string
  programId: string
  version: string
  /** ISO date (YYYY-MM-DD) */
  effectiveFrom: string
  changes: string
  status: CurriculumStatus
  /** The approved version in force today. */
  current: boolean
  returnNote: string | null
  createdBy: string
  createdAt: string
  submittedAt: string | null
  approvedAt: string | null
  steps: CurriculumStep[]
}

export interface CurriculumInput {
  version: string
  effectiveFrom: string
  changes: string
  steps: string[]
}

export interface BankQuestion {
  id: string
  courseId: string
  courseCode: string
  cloId: string
  cloCode: string
  text: string
  bloom: BloomLevel
  marks: number
  status: QuestionStatus
  authorId: string | null
  author: string
  reviewedBy: string | null
  approvedBy: string | null
  updatedAt: string
}

export interface QuestionInput {
  cloId: string
  text: string
  bloom: BloomLevel
  marks: number
}

export interface RubricCriterion {
  name: string
  /** Percent of the rubric. Criteria in one rubric add up to 100. */
  weight: number
  cloId: string | null
  cloCode: string | null
  description: string
}

export interface Rubric {
  id: string
  courseId: string
  courseCode: string
  title: string
  criteria: RubricCriterion[]
  updatedBy: string
  updatedAt: string
}

export interface RubricInput {
  title: string
  criteria: { name: string; weight: number; cloId: string | null; description: string }[]
}

export interface ResearchItem {
  title: string
  year: number
  kind: ResearchKind
}

export interface TaughtCourse {
  code: string
  title: string
  term: string
  programCode: string
}

export interface FacultyProfile {
  userId: string
  name: string
  role: string
  /** False until the person fills in their profile (only from GET /faculty/me). */
  exists: boolean
  rank: string
  qualification: string
  specialisation: string
  teachingHours: number
  workloadLimit: number
  advisees: number
  research: ResearchItem[]
  /** Course offerings whose instructor is this person's name. */
  courses: TaughtCourse[]
  updatedAt: string | null
}

export interface FacultyProfileInput {
  rank: string
  qualification: string
  specialisation: string
  teachingHours: string
  advisees: number
  research: ResearchItem[]
}

export interface WarningCourse {
  code: string
  term: string
  /** null: attendance or Moodle activity only, no marks yet. */
  average: number | null
  failed: boolean
  /** Assessments of the course this student has no mark for. */
  missing: number
  /** Percentage of sessions attended (attendance import). */
  attendance: number | null
  /** Last access to the linked Moodle course (ISO date). */
  lastActive: string | null
  inactive: boolean
}

export interface EarlyWarning {
  /** "S-" and 8 characters of the pseudonymous reference. Never the student ID. */
  code: string
  flags: WarningFlag[]
  level: WarningLevel | null
  courses: WarningCourse[]
  terms: { term: string; average: number }[]
}

export interface EarlyWarnings {
  programId: string
  passThreshold: number
  students: number
  warnings: EarlyWarning[]
}
