import { expect, test } from '@playwright/test'
import { EVIDENCE_SEED } from '@/features/evidence/data'
import { expiryStateOf } from '@/features/evidence/utils'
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
  test('derives expiry state from the demo date (2026-12-03)', () => {
    const byId = Object.fromEntries(EVIDENCE_SEED.map((item) => [item.id, expiryStateOf(item)]))
    expect(byId['EV-001']).toBe('none')
    expect(byId['EV-003']).toBe('expired')
    expect(byId['EV-007']).toBe('expiring')
    expect(byId['EV-009']).toBe('expired')
  })

  test('one file can link to many criteria', () => {
    expect(EVIDENCE_SEED.some((item) => item.tags.length > 1)).toBe(true)
  })
})
