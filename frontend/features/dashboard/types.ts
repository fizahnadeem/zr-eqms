export type InsightStatus = 'open' | 'accepted' | 'dismissed'

export interface Insight {
  id: string
  title: string
  sourceCode: string
  sourceLabel: string
}

export interface TrendPoint {
  term: string
  attainment: number
}

export interface ProgramScore {
  program: string
  attainment: number
}

export interface DeadlineEvent {
  id: string
  date: string
  title: string
  kind: 'deadline' | 'visit'
}

export interface OverdueAction {
  id: string
  title: string
  dueOn: string
  owner: string
}
