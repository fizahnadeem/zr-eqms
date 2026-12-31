import type { CriterionStatus, ReviewDecision } from './types'

/** A criterion of an imported framework with its live state (GET /v1/frameworks, /v1/frameworks/{id}). */
export interface LiveCriterion {
  id: string
  code: string
  standard: string
  title: string
  weight: number
  /** From the latest human review; "unclear" until a person has decided (AI-3). */
  status: CriterionStatus
  evidenceIds: string[]
  awaitingReview: boolean
  evaluating: boolean
  /** Phase 11: accepted evidence added or updated since the latest AI evaluation (Evaluate again includes it). */
  newEvidence?: boolean
}

/** The latest AI verdict for a criterion, after the server's quote check (AI-2). */
export interface LiveVerdict {
  id: string
  status: CriterionStatus
  suggestedStatus: CriterionStatus
  verified: boolean
  quote: string
  rationale: string
  confidence: number
  evidenceId: string | null
  evidenceTitle: string | null
  page: number | null
  sourceText: string | null
  passages: number
  provider: string
  model: string
  /** Why the server's quote check held the verdict back, e.g. instruction_like (AI review M2). */
  flags?: string[]
  /** Evidence chunks with and without vectors when the verdict was made (AI review M5). */
  chunksEmbedded?: number
  chunksPending?: number
  createdAt: string
}

export interface LiveReview {
  id: string
  decision: ReviewDecision
  finalStatus: CriterionStatus
  aiStatus: CriterionStatus | null
  note: string
  reviewer: string
  reviewerRole: string
  verdictId: string | null
  at: string
}

export interface EvaluationState {
  status: 'idle' | 'queued' | 'running' | 'failed'
  errorCode: string | null
}

/** GET /v1/criteria/{id} */
export interface LiveCriterionDetail {
  criterion: LiveCriterion
  framework: { id: string; name: string; body: string; version: string }
  verdict: LiveVerdict | null
  reviews: LiveReview[]
  evaluation: EvaluationState
}

export interface EvaluateResult {
  queued: number
  alreadyRunning: number
}
