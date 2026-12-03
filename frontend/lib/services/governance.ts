import { COMMITTEES, DECISIONS, MEETINGS, POLICIES } from '@/features/governance/data'
import type { Committee, Decision, Meeting, PolicyWithReview } from '@/features/governance/types'
import { policyReviewState, todayIsoDate } from '@/features/governance/utils'

export async function getCommittees(): Promise<Committee[]> {
  return COMMITTEES
}

export async function getMeetings(): Promise<Meeting[]> {
  return MEETINGS
}

export async function getPolicies(referenceDate: string = todayIsoDate()): Promise<PolicyWithReview[]> {
  return POLICIES.map((policy) => ({
    ...policy,
    reviewState: policyReviewState(policy.reviewDue, referenceDate),
  }))
}

export async function getDecisions(): Promise<Decision[]> {
  return DECISIONS
}
