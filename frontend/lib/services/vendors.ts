import { VENDORS } from '@/features/vendors/data'
import type { Vendor } from '@/features/vendors/types'

export async function getVendors(): Promise<Vendor[]> {
  return VENDORS.map((vendor) => ({ ...vendor }))
}
