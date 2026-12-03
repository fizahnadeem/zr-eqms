import type { DeadlineEvent, Insight, OverdueAction, ProgramScore, TrendPoint } from './types'

export const PLO_TARGET = 70

export const INSIGHTS_SEED: Insight[] = [
  {
    id: 'ins-1',
    title: 'PLO3 attainment fell below target in CS 301 this term',
    sourceCode: 'EV-006',
    sourceLabel: 'Attainment report, Fall 2026',
  },
  {
    id: 'ins-2',
    title: 'Three CLOs in CS 210 have no linked assessment rubric',
    sourceCode: 'EV-008',
    sourceLabel: 'Rubric set for CS courses',
  },
  {
    id: 'ins-3',
    title: 'Advising records for 2025 expired on 30 October and need renewal before the ABET visit',
    sourceCode: 'EV-009',
    sourceLabel: 'Admission and advising records',
  },
]

export const PLO_TREND: TrendPoint[] = [
  { term: 'Fall 24', attainment: 66 },
  { term: 'Spring 25', attainment: 69 },
  { term: 'Fall 25', attainment: 71 },
  { term: 'Spring 26', attainment: 74 },
]

export const PROGRAM_SCORES: ProgramScore[] = [
  { program: 'BSCS', attainment: 74 },
  { program: 'BSEE', attainment: 68 },
  { program: 'MBA', attainment: 81 },
]

export const DEADLINES: DeadlineEvent[] = [
  { id: 'dl-1', date: '2026-12-18', title: 'Internal mock review: BSCS', kind: 'deadline' },
  { id: 'dl-2', date: '2026-12-20', title: 'Faculty qualifications register due', kind: 'deadline' },
  { id: 'dl-3', date: '2027-01-10', title: 'Self-assessment report submission', kind: 'deadline' },
  { id: 'dl-4', date: '2027-02-03', title: 'External review visit: NCAAA', kind: 'visit' },
]

export const OVERDUE_ACTIONS: OverdueAction[] = [
  { id: 'act-1', title: 'Close rubric gap for CS 210 assessments', dueOn: '2026-11-20', owner: 'Dr. Sara Ahmed' },
  { id: 'act-2', title: 'Upload Q2 council minutes', dueOn: '2026-11-28', owner: 'Omar Siddiqui' },
]
