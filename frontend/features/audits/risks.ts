// Risk register (RSK-1, phase 11): shapes of the API in api/app/schemas/risks.py, and the heatmap arithmetic.
import type { StatusTone } from '@/components/shared/status-badge'
import type { FindingStatus } from './types'

export type RiskCategory = 'academic' | 'compliance' | 'operational' | 'financial' | 'reputational' | 'strategic'
export type RiskStatus = 'open' | 'mitigating' | 'accepted' | 'closed'
export type RiskLevel = 'low' | 'medium' | 'high' | 'critical'

export const RISK_CATEGORIES: RiskCategory[] = ['academic', 'compliance', 'operational', 'financial', 'reputational', 'strategic']
export const RISK_STATUSES: RiskStatus[] = ['open', 'mitigating', 'accepted', 'closed']
export const RISK_LEVELS: RiskLevel[] = ['low', 'medium', 'high', 'critical']
/** Likelihood and impact are both rated 1 (rare, negligible) to 5 (almost certain, severe). */
export const SCALE = [1, 2, 3, 4, 5] as const

export interface LinkedFinding {
  id: string
  code: string
  statement: string
  status: FindingStatus
}

export interface Risk {
  id: string
  code: string
  title: string
  description: string
  category: RiskCategory
  likelihood: number
  impact: number
  score: number
  level: RiskLevel
  ownerName: string
  ownerId: string | null
  mitigation: string
  status: RiskStatus
  reviewOn: string | null
  reviewDue: boolean
  findings: LinkedFinding[]
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface RiskInput {
  title: string
  description: string
  category: RiskCategory
  likelihood: number
  impact: number
  ownerId?: string
  ownerName?: string
  mitigation: string
  reviewOn?: string | null
}

export interface RiskPatch extends Partial<RiskInput> {
  status?: RiskStatus
  clearReviewOn?: boolean
}

/** The same fixed bands as the API: low 1-4, medium 5-9, high 10-14, critical 15-25. */
export function riskLevel(score: number): RiskLevel {
  return score <= 4 ? 'low' : score <= 9 ? 'medium' : score <= 14 ? 'high' : 'critical'
}

export const LEVEL_TONE: Record<RiskLevel, StatusTone> = {
  low: 'success',
  medium: 'neutral',
  high: 'warning',
  critical: 'danger',
}

export const STATUS_TONE: Record<RiskStatus, StatusTone> = {
  open: 'danger',
  mitigating: 'warning',
  accepted: 'neutral',
  closed: 'success',
}

/** Heatmap cell fills, one per level; every cell also carries its count and an accessible name. */
export const LEVEL_FILL: Record<RiskLevel, string> = {
  low: 'bg-success/20',
  medium: 'bg-warning/20',
  high: 'bg-warning/50',
  critical: 'bg-destructive/40',
}

/** Live (not closed) risks per likelihood x impact cell, keyed "likelihood-impact". */
export function heatmapCounts(risks: Risk[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const risk of risks) {
    if (risk.status === 'closed') continue
    const key = `${risk.likelihood}-${risk.impact}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}
