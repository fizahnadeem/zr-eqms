/** Matches api/app/schemas/governance.py (phase 10, GOV-1). States are computed by the API. */
export type VendorRisk = 'low' | 'medium' | 'high'
export type DueDiligenceStatus = 'complete' | 'pending' | 'expired'
export type ContractState = 'none' | 'active' | 'ending' | 'ended'

export interface Vendor {
  id: string
  name: string
  service: string
  ownerName: string
  ownerId: string | null
  risk: VendorRisk
  /** "expired" when completed more than 12 months ago (api/app/core/windows.py). */
  dueDiligence: DueDiligenceStatus
  dueDiligenceOn: string | null
  dueDiligenceExpiresOn: string | null
  contractEnd: string | null
  /** "ending" within 90 days of the end date. */
  contractState: ContractState
  nextReview: string
  reviewOverdue: boolean
  notes: string
  updatedAt: string
}

export interface VendorInput {
  name: string
  service: string
  ownerName: string
  ownerId: string | null
  risk: VendorRisk
  dueDiligence: 'pending' | 'complete'
  dueDiligenceOn: string | null
  contractEnd: string | null
  nextReview: string
  notes: string
}
