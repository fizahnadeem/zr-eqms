import type { RoleId } from '@/lib/permissions'

/** Verdict states from 5-design.md section 5.7 and requirement ACC-2. */
export const CRITERION_STATUSES = ['met', 'partial', 'missing', 'unclear'] as const

export type CriterionStatus = (typeof CRITERION_STATUSES)[number]

export interface Criterion {
  id: string
  standard: string
  title: string
  status: CriterionStatus
  weight: number
  evidenceIds: string[]
  gap: string | null
}

export interface Framework {
  id: string
  name: string
  body: string
  /** Version of the imported standards document (ACC-1). */
  version: string
  importedOn: string
  criteria: Criterion[]
}

export interface SelfStudySection {
  key: string
  content: string
  status: 'draft' | 'approved'
  updatedAt: string
}

export interface ReviewFinding {
  id: string
  criterionId: string
  severity: 'major' | 'minor' | 'observation'
  text: string
}

/** An AI verdict for one criterion. It stays a suggestion until a person reviews it (AI-2, AI-3). */
export interface VerdictSuggestion {
  criterionId: string
  suggested: CriterionStatus
  evidenceId: string | null
  page: number | null
  /** The exact words the model quoted as support. */
  quote: string
  /** Extracted text of the cited passage, used to verify the quote. */
  sourceText: string
  rationale: string
  confidence: number
}

export type ReviewDecision = 'accepted' | 'changed' | 'rejected'

export interface CriterionReview {
  criterionId: string
  decision: ReviewDecision
  finalStatus: CriterionStatus
  note: string
  reviewer: RoleId
  at: string
}
