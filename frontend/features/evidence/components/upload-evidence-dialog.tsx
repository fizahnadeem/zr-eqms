'use client'

import { useState, type FormEvent } from 'react'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/lib/api/browser-client'
import { EVIDENCE_TYPES, type EvidenceInput, type EvidenceItem, type EvidenceType } from '@/features/evidence/types'
import { ACCEPT_ATTRIBUTE, validateUpload, type UploadFormErrors, type UploadFormValues } from '@/features/evidence/validation'
import { SyntheticDataNotice } from '@/features/pilot/synthetic-data-notice'
import { MAX_UPLOAD_MB } from '@/lib/constants'
import { useI18n } from '@/lib/i18n/i18n-context'

interface UploadEvidenceDialogProps {
  programs: string[]
  existing: EvidenceItem | null
  /** May reject (live uploads): the dialog then stays open and shows why. */
  onSubmit: (input: EvidenceInput) => Promise<void> | void
  onOpenChange: (open: boolean) => void
}

export function UploadEvidenceDialog({ programs, existing, onSubmit, onOpenChange }: UploadEvidenceDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.evidence.upload
  const isNewVersion = existing !== null
  const [values, setValues] = useState<UploadFormValues>(() => ({
    file: null,
    title: existing?.title ?? '',
    type: existing?.type ?? 'policy',
    program: existing?.program ?? programs[0] ?? '',
    expiresOn: existing?.expiresOn ?? '',
    owner: existing?.owner ?? '',
    note: '',
  }))
  const [errors, setErrors] = useState<UploadFormErrors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const message = (key: keyof UploadFormErrors) => {
    const code = errors[key]
    return code ? format(copy[code], { size: MAX_UPLOAD_MB }) : undefined
  }

  function update<K extends keyof UploadFormValues>(key: K, value: UploadFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextErrors = validateUpload(values, isNewVersion)
    setErrors(nextErrors)
    setServerError(null)
    if (Object.keys(nextErrors).length > 0 || !values.file) return
    setSubmitting(true)
    try {
      await onSubmit({
        title: values.title.trim(),
        type: values.type,
        program: values.program,
        fileName: values.file.name,
        sizeKb: Math.max(1, Math.round(values.file.size / 1024)),
        owner: values.owner.trim(),
        expiresOn: values.expiresOn || null,
        note: values.note.trim(),
        file: values.file,
      })
      onOpenChange(false)
    } catch (error) {
      const code = error instanceof ApiError ? error.code : ''
      if (code === 'file_too_large') setErrors({ file: 'tooLarge' })
      else if (code === 'file_type_not_allowed') setErrors({ file: 'invalidFile' })
      else if (code === 'file_content_mismatch') setServerError(copy.contentMismatch)
      else if (code === 'plan_storage_limit') setServerError(dict.plan.storageLimit)
      else setServerError(copy.failed)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isNewVersion ? dict.evidence.versions.newVersion : copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <SyntheticDataNotice />
          <FormField id="evidence-file" label={copy.fileName} error={message('file')}>
            <Input
              id="evidence-file"
              type="file"
              accept={ACCEPT_ATTRIBUTE}
              aria-invalid={errors.file ? true : undefined}
              onChange={(event) => update('file', event.target.files?.[0] ?? null)}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="evidence-title" label={copy.documentTitle} error={message('title')} className="sm:col-span-2">
              <Input id="evidence-title" value={values.title} disabled={isNewVersion} aria-invalid={errors.title ? true : undefined} onChange={(event) => update('title', event.target.value)} />
            </FormField>
            <FormField id="evidence-type" label={copy.type}>
              <NativeSelect id="evidence-type" value={values.type} disabled={isNewVersion} onChange={(event) => update('type', event.target.value as EvidenceType)}>
                {EVIDENCE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {dict.evidence.types[type]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="evidence-program" label={copy.program} error={message('program')}>
              {/* Typed, with the programmes already used as suggestions: no programme list ships with the app. */}
              <Input
                id="evidence-program"
                list="evidence-program-options"
                value={values.program}
                disabled={isNewVersion}
                aria-invalid={errors.program ? true : undefined}
                onChange={(event) => update('program', event.target.value)}
              />
              <datalist id="evidence-program-options">
                {programs.map((program) => (
                  <option key={program} value={program} />
                ))}
              </datalist>
            </FormField>
            <FormField id="evidence-expires" label={copy.expiresOn} error={message('expiresOn')}>
              <Input id="evidence-expires" type="date" value={values.expiresOn} aria-invalid={errors.expiresOn ? true : undefined} onChange={(event) => update('expiresOn', event.target.value)} />
            </FormField>
            <FormField id="evidence-owner" label={copy.owner} error={message('owner')}>
              <Input id="evidence-owner" value={values.owner} aria-invalid={errors.owner ? true : undefined} onChange={(event) => update('owner', event.target.value)} />
            </FormField>
            <FormField id="evidence-note" label={copy.note} className="sm:col-span-2">
              <Input id="evidence-note" value={values.note} onChange={(event) => update('note', event.target.value)} />
            </FormField>
          </div>
          {serverError && (
            <p role="alert" className="text-sm text-destructive">
              {serverError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {dict.evidence.actions.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? copy.uploading : isNewVersion ? dict.evidence.versions.uploadVersion : copy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
