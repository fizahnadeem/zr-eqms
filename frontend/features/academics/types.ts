export type CurriculumStatus = 'draft' | 'submitted' | 'approved'

export interface CurriculumApproval {
  id: string
  step: string
  approver: string
  /** ISO date (YYYY-MM-DD). Present once the step is done. */
  date?: string
  done: boolean
}

export interface CurriculumVersion {
  id: string
  program: string
  version: string
  status: CurriculumStatus
  /** ISO date (YYYY-MM-DD) */
  effectiveFrom: string
  changes: string
  approvals: CurriculumApproval[]
}

export type BloomLevel = 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create'
export type QuestionStatus = 'draft' | 'reviewed' | 'approved'

export interface BankQuestion {
  id: string
  course: string
  text: string
  bloom: BloomLevel
  status: QuestionStatus
  author: string
}

export interface RubricCriterion {
  id: string
  name: string
  /** Percentage of the rubric total. Criteria in one rubric sum to 100. */
  weight: number
}

export interface Rubric {
  id: string
  course: string
  title: string
  criteria: RubricCriterion[]
}

export interface FacultyProfile {
  id: string
  name: string
  rank: string
  researchOutputs: number
  teachingHours: number
  policyHours: number
  advisees: number
}

export type StudentFlag = 'low-attendance' | 'missed-assessment' | 'lms-inactive' | 'failed-course'
export type GpaTrend = 'up' | 'flat' | 'down'
export type WarningLevel = 'low' | 'medium' | 'high'

export interface EarlyWarning {
  id: string
  /** Student codes only. Names are not shown in this view. */
  studentCode: string
  program: string
  flags: StudentFlag[]
  gpaTrend: GpaTrend
  attendance: number
  advisor: string
}
