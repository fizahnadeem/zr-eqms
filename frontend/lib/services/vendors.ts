// Vendors (phase 10) have no backend yet: empty until they do.
import type { Vendor } from '@/features/vendors/types'

export async function getVendors(): Promise<Vendor[]> {
  return []
}
