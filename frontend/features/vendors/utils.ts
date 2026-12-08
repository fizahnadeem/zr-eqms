import type { StatusTone } from '@/features/governance/utils'
import type { ContractState, DueDiligenceStatus, Vendor, VendorRisk } from '@/features/vendors/types'

export function vendorRiskTone(risk: VendorRisk): StatusTone {
  if (risk === 'high') return 'danger'
  if (risk === 'medium') return 'warning'
  return 'success'
}

export function dueDiligenceTone(status: DueDiligenceStatus): StatusTone {
  if (status === 'expired') return 'danger'
  if (status === 'pending') return 'warning'
  return 'success'
}

export function contractTone(state: ContractState): StatusTone {
  if (state === 'ended') return 'danger'
  if (state === 'ending') return 'warning'
  return 'neutral'
}

/** The register's summary, from the states the API computed. */
export function vendorSummary(vendors: Pick<Vendor, 'reviewOverdue' | 'dueDiligence' | 'contractState'>[]) {
  return {
    total: vendors.length,
    overdueReview: vendors.filter((vendor) => vendor.reviewOverdue).length,
    expiredDiligence: vendors.filter((vendor) => vendor.dueDiligence === 'expired').length,
    contractsEnding: vendors.filter((vendor) => vendor.contractState === 'ending').length,
  }
}
