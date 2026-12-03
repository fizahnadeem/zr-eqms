export type VendorRisk = 'low' | 'medium' | 'high'
export type DueDiligenceStatus = 'complete' | 'pending' | 'expired'

export interface Vendor {
  id: string
  name: string
  service: string
  owner: string
  risk: VendorRisk
  dueDiligence: DueDiligenceStatus
  contractEnd: string
  nextReview: string
}
