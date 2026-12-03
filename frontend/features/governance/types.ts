export type CommitteeCadence = 'monthly' | 'quarterly' | 'annual'
export type CommitteeStatus = 'active' | 'dormant'
export type MinutesStatus = 'draft' | 'approved'
export type PolicyReviewState = 'current' | 'reviewDue' | 'overdue'

export interface CommitteeMember {
  name: string
  role: string
}

export interface Committee {
  id: string
  name: string
  purpose: string
  chair: string
  cadence: CommitteeCadence
  nextMeeting: string
  status: CommitteeStatus
  members: CommitteeMember[]
}

export interface MeetingAction {
  id: string
  description: string
  owner: string
  due: string
  done: boolean
}

export interface Meeting {
  id: string
  committeeId: string
  date: string
  attendees: number
  minutesStatus: MinutesStatus
  actions: MeetingAction[]
}

export interface Policy {
  id: string
  title: string
  owner: string
  version: string
  reviewDue: string
  approvedOn: string
}

export interface PolicyWithReview extends Policy {
  reviewState: PolicyReviewState
}

export interface Decision {
  id: string
  committeeId: string
  date: string
  summary: string
  rationale: string
}
