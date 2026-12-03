import type { StatusTone } from '@/features/governance/utils'
import type { DueDiligenceStatus, VendorRisk } from '@/features/vendors/types'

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
