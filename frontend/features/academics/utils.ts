import type { StatusTone } from '@/components/shared/status-badge'
import type {
  BankQuestion,
  BloomLevel,
  CurriculumStatus,
  FacultyProfile,
  QuestionStatus,
  Rubric,
  StudentFlag,
  WarningLevel,
} from '@/features/academics/types'

export const BLOOM_LEVELS: readonly BloomLevel[] = ['remember', 'understand', 'apply', 'analyze', 'evaluate', 'create']

const HIGHER_ORDER_LEVELS: readonly BloomLevel[] = ['analyze', 'evaluate', 'create']

/** Share of questions that should test analyze, evaluate or create. */
export const HIGHER_ORDER_TARGET = 0.3

const CURRICULUM_STATUS_TONE: Record<CurriculumStatus, StatusTone> = {
  draft: 'neutral',
  submitted: 'warning',
  approved: 'success',
}

const QUESTION_STATUS_TONE: Record<QuestionStatus, StatusTone> = {
  draft: 'neutral',
  reviewed: 'brand',
  approved: 'success',
}

const WARNING_LEVEL_TONE: Record<WarningLevel, StatusTone> = {
  low: 'success',
  medium: 'warning',
  high: 'danger',
}

export function curriculumStatusTone(status: CurriculumStatus): StatusTone {
  return CURRICULUM_STATUS_TONE[status]
}

export function questionStatusTone(status: QuestionStatus): StatusTone {
  return QUESTION_STATUS_TONE[status]
}

export function warningLevelTone(level: WarningLevel): StatusTone {
  return WARNING_LEVEL_TONE[level]
}

export function bloomCounts(questions: BankQuestion[]): Record<BloomLevel, number> {
  const counts = Object.fromEntries(BLOOM_LEVELS.map((level) => [level, 0])) as Record<BloomLevel, number>
  for (const question of questions) {
    counts[question.bloom] += 1
  }
  return counts
}

/** Returns a value from 0 to 1. Empty banks return 0. */
export function higherOrderShare(questions: BankQuestion[]): number {
  if (questions.length === 0) return 0
  const higherOrder = questions.filter((question) => HIGHER_ORDER_LEVELS.includes(question.bloom)).length
  return higherOrder / questions.length
}

export function rubricTotal(rubric: Rubric): number {
  return rubric.criteria.reduce((sum, criterion) => sum + criterion.weight, 0)
}

/** Ratio of teaching hours to the policy limit. Above 1 means over the limit. */
export function workloadRatio(profile: Pick<FacultyProfile, 'teachingHours' | 'policyHours'>): number {
  return profile.policyHours === 0 ? 0 : profile.teachingHours / profile.policyHours
}

export type WorkloadState = 'ok' | 'near' | 'over'

export function workloadState(ratio: number): WorkloadState {
  if (ratio > 1) return 'over'
  if (ratio >= 0.9) return 'near'
  return 'ok'
}

const WORKLOAD_TONE: Record<WorkloadState, StatusTone> = {
  ok: 'success',
  near: 'warning',
  over: 'danger',
}

export function workloadTone(state: WorkloadState): StatusTone {
  return WORKLOAD_TONE[state]
}

export function warningLevel(flags: StudentFlag[]): WarningLevel {
  if (flags.length >= 3) return 'high'
  if (flags.length === 2) return 'medium'
  return 'low'
}

/** Takes a value from 0 to 100, as stored for attendance and workload. */
export function formatPercent(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(value / 100)
}

/** Dates are stored as calendar dates, so they are formatted in UTC to match on server and client. */
export function formatAcademicDate(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${isoDate}T00:00:00Z`))
}
