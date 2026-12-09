// Matches api/app/schemas/outcomes.py (GET /v1/programs, GET /v1/programs/{id}).

export type ContributionLevel = 0 | 1 | 2 | 3
export type BloomLevel = 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create'

/** An account that may teach a course (GET /v1/instructors, phase 11): id and name only. */
export interface InstructorOption {
  id: string
  name: string
}

export interface ProgramSummary {
  id: string
  code: string
  name: string
  courseCount: number
}

export interface PeoStatement {
  code: string
  statement: string
}

export interface PloOutcome {
  id: string
  code: string
  statement: string
  bloom: BloomLevel
  target: number
  peos: string[]
  /** Programme PLO attainment, one decimal. Null until a mapped CLO has marks. */
  attainment: number | null
  attained: boolean | null
}

export interface CloOutcome {
  id: string
  code: string
  statement: string
  target: number
  /** PLO code to level 1-3. A missing code means not mapped. */
  contributions: Partial<Record<string, ContributionLevel>>
  students: number
  attainment: number | null
  attained: boolean | null
}

export interface CourseOffering {
  id: string
  code: string
  title: string
  term: string
  instructor: string
  /** The instructor's account (phase 11, role scoping), or null when only a name was imported. */
  instructorId?: string | null
  clos: CloOutcome[]
  /** PLO code to course PLO attainment, PLOs with data only. */
  ploAttainment: Partial<Record<string, number>>
  lastImport: string | null
  marksRows: number
  students: number
}

export interface TrendPoint {
  term: string
  attainment: number
  plos: Partial<Record<string, number>>
}

export interface ProgramDetail {
  id: string
  code: string
  name: string
  passThreshold: number
  peos: PeoStatement[]
  plos: PloOutcome[]
  courses: CourseOffering[]
  trend: TrendPoint[]
}

export interface MarkRow {
  studentId: string
  courseCode: string
  assessment: string
  cloCode: string
  markPercent: number
}

export interface MarksImportResult {
  rows: number
  students: number
  course: CourseOffering
}

/** Reasons the server gives for a refused row (api/app/services/marks.py). */
export type MarkProblem = 'columns' | 'student_id' | 'course_mismatch' | 'assessment' | 'clo_unknown' | 'mark_invalid' | 'duplicate'
