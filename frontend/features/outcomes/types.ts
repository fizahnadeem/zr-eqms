export type ContributionLevel = 0 | 1 | 2 | 3

export interface PeoStatement {
  code: string
  statement: string
}

export interface PloOutcome {
  code: string
  statement: string
  target: number
  attainment: number
  bloom: string
}

export interface CloOutcome {
  id: string
  courseCode: string
  code: string
  statement: string
  contributions: Partial<Record<string, ContributionLevel>>
}

export interface CourseAttainment {
  courseCode: string
  values: Partial<Record<string, number>>
}

export interface AttainmentTrendPoint {
  term: string
  attainment: number
}

export interface MarkRow {
  studentId: string
  courseCode: string
  assessment: string
  cloCode: string
  markPercent: number
}

export interface MarksImportRecord {
  id: string
  rowCount: number
  importedAt: string
}
