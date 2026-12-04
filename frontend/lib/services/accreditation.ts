// Frameworks live in the database and come from the API when signed in (features/accreditation/
// use-imported-frameworks.ts). Without a session there are none: no sample frameworks are shipped.
import type { Framework } from '@/features/accreditation/types'

export async function getFrameworks(): Promise<Framework[]> {
  return []
}
