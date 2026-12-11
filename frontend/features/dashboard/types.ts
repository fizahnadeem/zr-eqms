// GET /v1/dashboard (phase 11, slice 4): api/app/schemas/dashboard.py.

/** Demo-store state of the retired demo-era AI insights card. */
export type InsightStatus = 'open' | 'accepted' | 'dismissed'

// GET /v1/dashboard/insights and POST /v1/dashboard/insights/digest: api/app/schemas/insights.py.
export type InsightKind =
  | 'overdueActions'
  | 'highRisks'
  | 'evidenceExpired'
  | 'evidenceExpiring'
  | 'criteriaMissing'
  | 'criteriaAwaitingReview'
  | 'plosBelowTarget'
  | 'kpisOffTarget'
  | 'policiesOverdue'
  | 'visitSoon'

export interface Insight {
  kind: InsightKind
  severity: 'high' | 'medium' | 'low'
  count: number
  codes: string[]
  href: string
}

export interface Digest {
  status: 'drafted' | 'rejected'
  text: string
  model: string
  insights: Insight[]
  suggestion: boolean
}

export interface StandardReadiness {
  standard: string
  score: number
  met: number
  total: number
}

export interface FrameworkReadiness {
  frameworkId: string
  name: string
  version: string
  score: number
  met: number
  total: number
  awaitingReview: number
  standards: StandardReadiness[]
}

export interface TermAttainment {
  term: string
  attainment: number
  programs: number
}

export interface ProgramAttainment {
  programId: string
  code: string
  name: string
  attainment: number | null
  plosAttained: number
  plos: number
}

export type DeadlineKind = 'audit' | 'visit' | 'action' | 'expiry' | 'survey'

export interface Deadline {
  date: string
  kind: DeadlineKind
  title: string
  href: string
}

export interface DashboardData {
  readiness: FrameworkReadiness[]
  trend: TermAttainment[]
  target: number
  programs: ProgramAttainment[]
  deadlines: Deadline[]
}
