// The zircomium Super Admin console (REG-1): shapes of /v1/platform/*.
import type { FrameworkVersion, RegulatorDocument } from '@/features/regulator/types'

export type { FrameworkVersion, RegulatorDocument }

export interface PlatformMe {
  adminId: string
  email: string
  name: string
  csrfToken?: string | null
}

export interface Regulator {
  id: string
  code: string
  name: string
  region: string
  scope: string
  website: string
  notes: string
  documents: RegulatorDocument[]
  frameworks: FrameworkVersion[]
  /** How many universities follow it. */
  universities: number
}

export interface RegulatorInput {
  code: string
  name: string
  region: string
  scope: string
  website: string
  notes: string
}

export interface AllocatedRegulator {
  regulatorId: string
  code: string
  name: string
  region: string
  isPrimary: boolean
}

export interface UniversityFramework {
  templateId: string
  regulatorCode: string
  code: string
  name: string
  version: string
  active: boolean
}

export interface PlatformUniversity {
  id: string
  name: string
  slug: string
  status: 'active' | 'suspended'
  accessExpiresOn: string | null
  regulators: AllocatedRegulator[]
  frameworks: UniversityFramework[]
}

export interface UniversityInput {
  name: string
  slug: string
  primaryRegulatorId: string
  adminEmail: string
  adminName: string
}

/** One framework version in the import format (docs/features/accreditation.md). */
export interface FrameworkImport {
  code: string
  name: string
  body: string
  version: string
  criteria: { code: string; standard: string; title: string; weight: number }[]
}

export interface ActivityEntry {
  id: string
  at: string
  actor: string
  action: string
  target: string
}

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,59}$/
export const REGULATOR_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,39}$/
