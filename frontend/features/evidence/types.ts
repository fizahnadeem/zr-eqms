export const EVIDENCE_TYPES = [
  'policy',
  'minutes',
  'survey',
  'syllabus',
  'courseReport',
  'dataset',
  'certificate',
  'other',
] as const

export type EvidenceType = (typeof EVIDENCE_TYPES)[number]

/** Worker pipeline state for an uploaded file (EVD-1): parse or OCR, then tag. */
export type ProcessingStatus = 'queued' | 'processing' | 'ready' | 'failed'

/** Language detected in the extracted text. */
export type DocumentLanguage = 'en' | 'ar' | 'mixed'

export type TagStatus = 'suggested' | 'accepted' | 'rejected'

export interface CriterionTag {
  id: string
  /** The criterion's code, as shown on screen (HEC-1.1). */
  criterionId: string
  status: TagStatus
  confidence: number
  /** Live records only: the criterion's title and framework, and whether a person or the AI made the link. */
  criterionTitle?: string
  framework?: string
  source?: 'ai' | 'manual'
}

export interface EvidenceVersion {
  version: number
  uploadedAt: string
  uploadedBy: string
  note: string
}

export interface EvidenceItem {
  id: string
  title: string
  type: EvidenceType
  program: string
  fileName: string
  sizeKb: number
  owner: string
  expiresOn: string | null
  uploadedAt: string
  processing: ProcessingStatus
  /** Why processing failed (live records), e.g. file_unreadable. */
  processingError?: string | null
  /** Null until the text has been extracted. */
  language: DocumentLanguage | null
  pageCount?: number | null
  /** True when text came from OCR of a scanned image. */
  scanned: boolean
  /** Live records: the AI analysis of the latest version (AI-1). A suggestion; it never changes the record. */
  analysis?: EvidenceAnalysis | null
  tags: CriterionTag[]
  versions: EvidenceVersion[]
  /** Live records (phase 11, role scoping): false when the record is outside what the caller may change. */
  canChange?: boolean
}

export interface EvidenceAnalysis {
  status: 'queued' | 'running' | 'done' | 'failed'
  errorCode: string | null
  title: string | null
  documentType: EvidenceType | null
  academicYear: string | null
  summary: string | null
  topics: string[]
}

export type ExpiryState = 'none' | 'valid' | 'expiring' | 'expired'

/** Extracted text of the latest version, identifiers already removed (GET /v1/evidence/{code}/text). */
export interface EvidenceText {
  version: number
  processing: ProcessingStatus
  pages: { page: number | null; text: string }[]
}

export interface EvidenceInput {
  title: string
  type: EvidenceType
  program: string
  fileName: string
  sizeKb: number
  owner: string
  expiresOn: string | null
  note: string
  /** The chosen file. Sent to the API when signed in; the demo store keeps only its name and size. */
  file?: File
}
