// Service functions return sample data. Replace their bodies with API calls when the backend exists.
import { FRAMEWORKS } from '@/features/accreditation/data'
import type { Framework } from '@/features/accreditation/types'

export async function getFrameworks(): Promise<Framework[]> {
  return FRAMEWORKS
}

export async function getFramework(id: string): Promise<Framework | undefined> {
  return FRAMEWORKS.find((framework) => framework.id === id)
}
