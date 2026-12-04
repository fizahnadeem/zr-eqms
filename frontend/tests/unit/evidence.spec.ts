import { expect, test } from '@playwright/test'
import type { EvidenceItem } from '@/features/evidence/types'
import { expiryStateOf } from '@/features/evidence/utils'
import { addDays, today } from '@/lib/clock'
import { hasAcceptedExtension, validateUpload, type UploadFormValues } from '@/features/evidence/validation'
import { MAX_UPLOAD_MB } from '@/lib/constants'

const base: UploadFormValues = { file: null, title: 'T', type: 'policy', program: 'P', expiresOn: '', owner: 'O', note: '' }
const fakeFile = (name: string, size: number) => ({ name, size }) as File

test.describe('upload validation (EVD-1, rule 3.4)', () => {
  test('accepts PDF, DOCX, XLSX and scanned images', () => {
    for (const name of ['a.pdf', 'b.DOCX', 'c.xlsx', 'd.jpg', 'e.png', 'f.tiff']) expect(hasAcceptedExtension(name)).toBe(true)
    for (const name of ['a.exe', 'b.html', 'c', 'd.pdf.js']) expect(hasAcceptedExtension(name)).toBe(false)
  })

  test('enforces the size limit and required fields', () => {
    expect(validateUpload({ ...base, file: fakeFile('a.pdf', MAX_UPLOAD_MB * 1024 * 1024 + 1) }, false).file).toBe('tooLarge')
    expect(validateUpload({ ...base, file: fakeFile('a.pdf', 10) }, false)).toEqual({})
    expect(validateUpload({ ...base, title: '', owner: '' }, false)).toEqual({ file: 'fileRequired', title: 'titleRequired', owner: 'ownerRequired' })
    expect(validateUpload({ ...base, file: fakeFile('a.pdf', 10), expiresOn: '2026-13-40' }, false).expiresOn).toBe('dateInvalid')
  })
})

test.describe('expiry (EVD-2)', () => {
  // Built in the test: the app ships no sample records.
  const item = (expiresOn: string | null): EvidenceItem => ({
    id: 'EV-001', title: 'T', type: 'policy', program: 'P', fileName: 'f.pdf', sizeKb: 1, owner: 'O', expiresOn,
    uploadedAt: '2026-01-01', processing: 'ready', language: 'en', scanned: false, tags: [], versions: [],
  })

  test('derives expiry state from today (30-day window)', () => {
    expect(expiryStateOf(item(null))).toBe('none')
    expect(expiryStateOf(item(addDays(today(), 200)))).toBe('valid')
    expect(expiryStateOf(item(addDays(today(), 17)))).toBe('expiring')
    expect(expiryStateOf(item(addDays(today(), -3)))).toBe('expired')
  })
})
