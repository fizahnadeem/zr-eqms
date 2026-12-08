'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { platformRequest } from '@/features/platform/api'
import type { Regulator, RegulatorDocument } from '@/features/platform/types'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const MAX_BYTES = 20 * 1024 * 1024
const ACCEPT = '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const LANGUAGES = ['en', 'ar', 'both'] as const

interface UploadDocumentDialogProps {
  regulator: Regulator
  onOpenChange: (open: boolean) => void
  onUploaded: (document: RegulatorDocument) => void
}

/** REG-1: one rule document (PDF or Word) for a regulator, optionally replacing an older one. */
export function UploadDocumentDialog({ regulator, onOpenChange, onUploaded }: UploadDocumentDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.platform.uploadDocument
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [edition, setEdition] = useState('')
  const [language, setLanguage] = useState<(typeof LANGUAGES)[number]>('en')
  const [replaces, setReplaces] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const current = regulator.documents.filter((document) => !document.superseded)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file || !title.trim()) return setError(copy.required)
    if (!/\.(pdf|docx)$/i.test(file.name)) return setError(copy.typeRefused)
    if (file.size > MAX_BYTES) return setError(copy.tooLarge)
    setError('')
    setSubmitting(true)
    const form = new FormData()
    form.append('file', file)
    form.append('title', title.trim())
    form.append('edition', edition.trim())
    form.append('language', language)
    if (replaces) form.append('replaces', replaces)
    try {
      const document = await platformRequest<RegulatorDocument>(`/regulators/${regulator.id}/documents`, {
        method: 'POST',
        form,
      })
      toast.success(format(copy.uploaded, { title: document.title }))
      onUploaded(document)
      onOpenChange(false)
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : ''
      setError(
        code === 'file_too_large' ? copy.tooLarge : code === 'file_type_not_allowed' || code === 'file_content_mismatch'
            ? copy.typeRefused : copy.failed,
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <FormField id="document-file" label={copy.file}>
            <Input id="document-file" type="file" accept={ACCEPT} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </FormField>
          <FormField id="document-title" label={copy.docTitle}>
            <Input id="document-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={300} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="document-edition" label={copy.edition}>
              <Input
                id="document-edition"
                value={edition}
                placeholder={copy.editionPlaceholder}
                onChange={(event) => setEdition(event.target.value)}
                maxLength={100}
              />
            </FormField>
            <FormField id="document-language" label={copy.language}>
              <NativeSelect
                id="document-language"
                value={language}
                onChange={(event) => setLanguage(event.target.value as (typeof LANGUAGES)[number])}
              >
                {LANGUAGES.map((value) => (
                  <option key={value} value={value}>
                    {copy.languages[value]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          {current.length > 0 && (
            <FormField id="document-replaces" label={copy.replaces}>
              <NativeSelect id="document-replaces" value={replaces} onChange={(event) => setReplaces(event.target.value)}>
                <option value="">{copy.replacesNone}</option>
                {current.map((document) => (
                  <option key={document.id} value={document.id}>
                    {document.edition ? `${document.title} (${document.edition})` : document.title}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {copy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
