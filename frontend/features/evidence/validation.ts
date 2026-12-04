import { ACCEPTED_UPLOAD_EXTENSIONS, MAX_UPLOAD_MB } from '@/lib/constants'
import type { EvidenceType } from './types'

export interface UploadFormValues {
  file: File | null
  title: string
  type: EvidenceType
  program: string
  expiresOn: string
  owner: string
  note: string
}

export type UploadErrorKey =
  | 'fileRequired'
  | 'invalidFile'
  | 'tooLarge'
  | 'titleRequired'
  | 'programRequired'
  | 'ownerRequired'
  | 'dateInvalid'
export type UploadFormErrors = Partial<Record<'file' | 'title' | 'program' | 'owner' | 'expiresOn', UploadErrorKey>>

export const ACCEPT_ATTRIBUTE = ACCEPTED_UPLOAD_EXTENSIONS.map((extension) => `.${extension}`).join(',')

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
}

export function hasAcceptedExtension(fileName: string): boolean {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? ''
  return (ACCEPTED_UPLOAD_EXTENSIONS as readonly string[]).includes(extension)
}

/** Validates upload type and size (rule 3.4). The server repeats these checks. */
export function validateUpload(values: UploadFormValues, isNewVersion: boolean): UploadFormErrors {
  const errors: UploadFormErrors = {}
  if (!values.file) errors.file = 'fileRequired'
  else if (!hasAcceptedExtension(values.file.name)) errors.file = 'invalidFile'
  else if (values.file.size > MAX_UPLOAD_MB * 1024 * 1024) errors.file = 'tooLarge'
  if (!isNewVersion && !values.title.trim()) errors.title = 'titleRequired'
  if (!isNewVersion && !values.program.trim()) errors.program = 'programRequired'
  if (!values.owner.trim()) errors.owner = 'ownerRequired'
  if (values.expiresOn && !isIsoDate(values.expiresOn)) errors.expiresOn = 'dateInvalid'
  return errors
}
