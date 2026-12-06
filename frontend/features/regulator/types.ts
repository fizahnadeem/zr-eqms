/** GET /v1/regulator (REG-1): the regulators allocated to the caller's university, read-only. */
export interface RegulatorDocument {
  id: string
  title: string
  edition: string
  language: 'en' | 'ar' | 'both'
  fileName: string
  kind: string
  sizeBytes: number
  uploadedAt: string
  superseded: boolean
}

export interface FrameworkVersion {
  id: string
  code: string
  name: string
  body: string
  version: string
  criteriaCount: number
  importedOn: string
}

export interface MyRegulator {
  code: string
  name: string
  region: string
  scope: string
  website: string
  isPrimary: boolean
  documents: RegulatorDocument[]
  frameworks: FrameworkVersion[]
}

export interface MyRegulators {
  regulators: MyRegulator[]
  contactEmail: string
}
