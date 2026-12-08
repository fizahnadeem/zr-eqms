import type { ComponentProps } from 'react'
import type { StatusBadge } from '@/components/shared/status-badge'
import type {
  ActionStatus,
  CommitteeStatus,
  MinutesStatus,
  Policy,
  PolicyReviewState,
  VersionStatus,
} from '@/features/governance/types'
import { EVIDENCE_CODE } from '@/features/audits/utils'

export type StatusTone = ComponentProps<typeof StatusBadge>['tone']

/** Same limits as the API (api/app/schemas/governance.py). */
export const MINUTES_MAX = 20000
export const SUMMARY_MAX = 2000

export function committeeStatusTone(status: CommitteeStatus): StatusTone {
  return status === 'active' ? 'success' : 'neutral'
}

export function minutesStatusTone(status: MinutesStatus): StatusTone {
  return status === 'approved' ? 'success' : 'neutral'
}

export function actionTone(status: ActionStatus, overdue: boolean): StatusTone {
  if (status === 'done') return 'success'
  return overdue ? 'danger' : 'warning'
}

export function versionStatusTone(status: VersionStatus): StatusTone {
  if (status === 'approved') return 'success'
  return status === 'draft' ? 'warning' : 'neutral'
}

export function policyStateTone(state: PolicyReviewState): StatusTone {
  if (state === 'overdue') return 'danger'
  if (state === 'reviewDue') return 'warning'
  if (state === 'draft') return 'neutral'
  return 'success'
}

/** An evidence code is optional; when given it must look like EV-001 (the API also checks it exists). */
export function validEvidenceCode(value: string): boolean {
  const code = value.trim()
  return code === '' || EVIDENCE_CODE.test(code)
}

/** Only an approved policy can be published. Mirrors the API's 409 policy_not_approved. */
export function canPublishPolicy(policy: Pick<Policy, 'current' | 'published'>): boolean {
  return !policy.published && policy.current !== null
}

/** Counts for the register's summary: policies whose review is due soon or overdue. */
export function reviewCounts(policies: Pick<Policy, 'reviewState'>[]): Record<PolicyReviewState, number> {
  const counts: Record<PolicyReviewState, number> = { draft: 0, current: 0, reviewDue: 0, overdue: 0 }
  for (const policy of policies) counts[policy.reviewState] += 1
  return counts
}

/** The public page's address for a university (shown to administrators once it is switched on). */
export function transparencyPath(slug: string): string {
  return `/transparency/${encodeURIComponent(slug)}`
}
