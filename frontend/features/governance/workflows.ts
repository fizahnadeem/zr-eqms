// Configurable workflows (GOV-1, phase 11, slice 9): api/app/schemas/workflows.py.
import type { StatusTone } from '@/components/shared/status-badge'
import { ApiError } from '@/lib/api/browser-client'
import { errorCode, invalidField, isOutOfScope } from '@/lib/api/server-errors'

export const TARGET_TYPES = ['evidence', 'policy', 'risk', 'finding', 'course', 'other'] as const
export type TargetType = (typeof TARGET_TYPES)[number]
export const STEP_ROLES = ['qaDirector', 'dean', 'programCoordinator', 'faculty', 'universityAdmin'] as const
export type StepRole = (typeof STEP_ROLES)[number]
export type RunStatus = 'running' | 'approved' | 'returned' | 'cancelled'
export const MAX_STEPS = 6

export interface WorkflowStep {
  name: string
  role: StepRole
}

export interface WorkflowTemplate {
  id: string
  name: string
  targetType: TargetType
  steps: WorkflowStep[]
  active: boolean
  runs: number
  createdBy: string
  updatedAt: string
}

export interface TemplateInput {
  name: string
  targetType: TargetType
  steps: WorkflowStep[]
  active: boolean
}

export interface RunStep extends WorkflowStep {
  position: number
  decision: 'approved' | 'returned' | null
  decidedBy: string | null
  note: string
  decidedAt: string | null
}

export interface WorkflowRun {
  id: string
  code: string
  templateId: string
  templateName: string
  targetType: TargetType
  targetCode: string
  title: string
  status: RunStatus
  currentStep: number
  steps: RunStep[]
  startedBy: string
  startedById: string | null
  startedAt: string
  finishedAt: string | null
  canDecide: boolean
  canCancel: boolean
}

export const RUN_STATUS_TONE: Record<RunStatus, StatusTone> = {
  running: 'brand',
  approved: 'success',
  returned: 'warning',
  cancelled: 'neutral',
}

/** Where a run's record lives, for the link next to its code. "other" has no record. */
export function targetHref(type: TargetType, code: string): string | null {
  if (!code) return null
  switch (type) {
    case 'evidence':
      return `/evidence?id=${encodeURIComponent(code)}`
    case 'policy':
      return '/governance?tab=policies'
    case 'risk':
      return '/audits?tab=risks'
    case 'finding':
      return '/audits'
    case 'course':
      return '/outcomes'
    default:
      return null
  }
}

/** A template is complete when it has a name and every step has a name and a role. */
export function templateProblems(input: TemplateInput): 'name' | 'steps' | null {
  if (!input.name.trim()) return 'name'
  if (input.steps.length === 0 || input.steps.length > MAX_STEPS || input.steps.some((s) => !s.name.trim())) return 'steps'
  return null
}

export type WorkflowProblem =
  | 'outOfScope'
  | 'alreadyDecided'
  | 'finished'
  | 'targetNotFound'
  | 'offeringRequired'
  | 'needReason'
  | 'needTitle'
  | 'failed'

/**
 * Why starting or deciding a run was refused. 404 not_found: the template or run is not in the person's scope (or
 * is gone), so the screen reloads. already_decided / workflow_finished: someone acted first. 422 on `note`: a Return
 * without a reason; 422 on `title`: a run started without saying what is approved (blank after trimming).
 */
export function workflowProblem(failure: unknown): WorkflowProblem {
  if (isOutOfScope(failure)) return 'outOfScope'
  const code = errorCode(failure)
  if (code === 'already_decided') return 'alreadyDecided'
  if (code === 'workflow_finished') return 'finished'
  if (code === 'target_not_found') return 'targetNotFound'
  if (code === 'course_offering_required') return 'offeringRequired'
  if (invalidField(failure, 'note')) return 'needReason'
  if (invalidField(failure, 'title')) return 'needTitle'
  return 'failed'
}

/** Which template field a 422 refused: the chain's name, or a step's name (`steps.N.name`). */
export function templateFieldProblem(failure: unknown): 'name' | 'steps' | null {
  if (invalidField(failure, 'name')) return 'name'
  if (invalidField(failure, 'steps')) return 'steps'
  return null
}

/** The steps a 422 named (`steps.N.name` → N), or every step when it named none in particular. */
export function refusedSteps(failure: unknown, count: number): number[] {
  const fields = failure instanceof ApiError && failure.status === 422 ? failure.fields : []
  const named = fields.flatMap((field) => {
    const match = /^steps\.(\d+)(\.|$)/.exec(field)
    return match && Number(match[1]) < count ? [Number(match[1])] : []
  })
  return named.length ? [...new Set(named)].sort((a, b) => a - b) : Array.from({ length: count }, (_, i) => i)
}

/** POST /governance/workflows/runs. courseId pins a course chain to one offering when its code names several. */
export interface RunStart {
  templateId: string
  targetCode: string
  title: string
  courseId?: string
}

/** One offering of a course (a course per term), as GET /course-files lists them. */
export interface CourseChoice {
  id: string
  code: string
  term: string
  program: string
}

/**
 * The offerings a course chain could start on: those with the typed code (any case, trimmed). `changes` keeps the
 * ones the starter may change, as the API counts them; `all` ignores it (used once the API asked for a choice).
 */
export function offeringsFor(
  offerings: CourseChoice[],
  code: string,
  changes: (courseId: string) => boolean,
  all = false,
): CourseChoice[] {
  const wanted = code.trim().toUpperCase()
  if (!wanted) return []
  return offerings.filter((offering) => offering.code.toUpperCase() === wanted && (all || changes(offering.id)))
}
