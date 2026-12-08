/** Matches api/app/schemas/governance.py (phase 10, GOV-1). States are computed by the API. */
export type CommitteeCadence = 'monthly' | 'quarterly' | 'annual'
export type CommitteeStatus = 'active' | 'dormant'
export type MemberRole = 'chair' | 'secretary' | 'member' | 'observer'
export type MinutesStatus = 'draft' | 'approved'
export type ActionStatus = 'todo' | 'done'
export type VersionStatus = 'draft' | 'approved' | 'superseded'
export type PolicyReviewState = 'draft' | 'current' | 'reviewDue' | 'overdue'

export interface Person {
  id: string
  name: string
}

export interface CommitteeMember {
  id: string
  name: string
  memberRole: MemberRole
  hasAccount: boolean
}

export interface Committee {
  id: string
  name: string
  purpose: string
  cadence: CommitteeCadence
  status: CommitteeStatus
  /** A title, never a name: this is what the public page shows. */
  chairTitle: string
  published: boolean
  publishedBy: string | null
  publishedAt: string | null
  members: CommitteeMember[]
  meetings: number
  lastMeeting: string | null
}

export interface CommitteeInput {
  name: string
  purpose: string
  cadence: CommitteeCadence
  status: CommitteeStatus
  chairTitle: string
}

export interface MeetingAction {
  id: string
  meetingId: string
  committeeId: string
  committeeName: string
  heldOn: string
  description: string
  ownerName: string
  /** The caller is the linked owner, so may mark it done. */
  mine: boolean
  dueOn: string
  status: ActionStatus
  overdue: boolean
  doneBy: string | null
  doneAt: string | null
}

export interface Meeting {
  id: string
  committeeId: string
  committeeName: string
  heldOn: string
  attendees: number
  minutes: string
  minutesStatus: MinutesStatus
  createdBy: string
  updatedAt: string
  approvedBy: string | null
  approvedAt: string | null
  actions: MeetingAction[]
}

export interface PolicyVersion {
  id: string
  version: string
  summary: string
  evidenceCode: string | null
  reviewDue: string
  status: VersionStatus
  draftedBy: string
  createdAt: string
  approvedBy: string | null
  approvedAt: string | null
}

export interface Policy {
  id: string
  code: string
  title: string
  ownerName: string
  ownerId: string | null
  category: string
  published: boolean
  publishedBy: string | null
  publishedAt: string | null
  reviewState: PolicyReviewState
  /** The approved version in force. */
  current: PolicyVersion | null
  draft: PolicyVersion | null
  /** Newest first. */
  versions: PolicyVersion[]
}

export interface VersionInput {
  version: string
  summary: string
  evidenceCode: string | null
  reviewDue: string
}

export interface Decision {
  id: string
  code: string
  committeeId: string
  committeeName: string
  meetingId: string | null
  meetingDate: string | null
  decidedOn: string
  summary: string
  rationale: string
  recordedBy: string
  createdAt: string
}

export interface TransparencySettings {
  enabled: boolean
  contact: string | null
  slug: string
  updatedBy: string | null
  updatedAt: string | null
}

/** GET /v1/public/transparency/{slug}: only what people approved and published, and no personal names. */
export interface PublicTransparency {
  university: string
  contact: string
  policies: { code: string; title: string; version: string; approvedOn: string }[]
  committees: { name: string; purpose: string; cadence: CommitteeCadence; chairTitle: string }[]
}
