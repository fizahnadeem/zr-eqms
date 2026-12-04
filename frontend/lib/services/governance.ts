// Governance (GOV-1, phase 10) has no backend yet: empty until it does.
import type { Committee, Decision, Meeting, PolicyWithReview } from '@/features/governance/types'

export async function getCommittees(): Promise<Committee[]> {
  return []
}

export async function getMeetings(): Promise<Meeting[]> {
  return []
}

export async function getPolicies(): Promise<PolicyWithReview[]> {
  return []
}

export async function getDecisions(): Promise<Decision[]> {
  return []
}
