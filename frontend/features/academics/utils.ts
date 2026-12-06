import type { StatusTone } from '@/components/shared/status-badge'
import type {
  BankQuestion,
  BloomLevel,
  CurriculumStatus,
  QuestionStatus,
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
  low: 'neutral',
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

export function bloomCounts(questions: Pick<BankQuestion, 'bloom'>[]): Record<BloomLevel, number> {
  const counts = Object.fromEntries(BLOOM_LEVELS.map((level) => [level, 0])) as Record<BloomLevel, number>
  for (const question of questions) counts[question.bloom] += 1
  return counts
}

/** Returns a value from 0 to 1. Empty banks return 0. */
export function higherOrderShare(questions: Pick<BankQuestion, 'bloom'>[]): number {
  if (questions.length === 0) return 0
  return questions.filter((question) => HIGHER_ORDER_LEVELS.includes(question.bloom)).length / questions.length
}

export function weightTotal(criteria: { weight: number }[]): number {
  return criteria.reduce((sum, criterion) => sum + (Number.isFinite(criterion.weight) ? criterion.weight : 0), 0)
}

/** Ratio of teaching hours to the workload limit. Above 1 means over the limit. */
export function workloadRatio(teachingHours: number, limit: number): number {
  return limit <= 0 ? 0 : teachingHours / limit
}

export type WorkloadState = 'ok' | 'near' | 'over'

export function workloadState(ratio: number): WorkloadState {
  if (ratio > 1) return 'over'
  if (ratio >= 0.9) return 'near'
  return 'ok'
}

const WORKLOAD_TONE: Record<WorkloadState, StatusTone> = { ok: 'success', near: 'warning', over: 'danger' }

export function workloadTone(state: WorkloadState): StatusTone {
  return WORKLOAD_TONE[state]
}

/** Teaching hours as typed in the profile form: 0 to 80 in steps of 0.1. */
export function validHours(value: string): boolean {
  return /^\d{1,2}(\.\d)?$/.test(value.trim()) && Number(value) <= 80
}
