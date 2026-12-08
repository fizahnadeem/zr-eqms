'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { platformRequest } from '@/features/platform/api'
import type { FrameworkImport, FrameworkVersion } from '@/features/platform/types'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const MAX_FILE_BYTES = 2 * 1024 * 1024

interface ImportFrameworkDialogProps {
  regulatorId: string
  onImported: (framework: FrameworkVersion) => void
  onOpenChange: (open: boolean) => void
}

/**
 * REG-1 (was ACC-1 in each university): import one framework version for a regulator from a JSON file. The
 * API validates the format and refuses duplicates; universities use it once the Super Admin switches it on.
 */
export function ImportFrameworkDialog({ regulatorId, onImported, onOpenChange }: ImportFrameworkDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.platform.importFramework
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | undefined>()
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file || file.size > MAX_FILE_BYTES) return setError(copy.fileRequired)
    let body: FrameworkImport
    try {
      body = JSON.parse(await file.text()) as FrameworkImport
    } catch {
      return setError(copy.notJson)
    }
    setSubmitting(true)
    try {
      const created = await platformRequest<FrameworkVersion>(`/regulators/${regulatorId}/frameworks`, {
        method: 'POST',
        body,
      })
      onImported(created)
      toast.success(format(copy.imported, { name: created.name, version: created.version, count: created.criteriaCount }))
      onOpenChange(false)
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : ''
      setError(code === 'framework_version_exists' ? copy.versionExists : code === 'invalid_request' ? copy.invalid : copy.failed)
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
          <FormField id="framework-file" label={copy.file} error={error}>
            <Input
              id="framework-file"
              type="file"
              accept=".json,application/json"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'framework-file-error' : undefined}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null)
                setError(undefined)
              }}
            />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? copy.importing : copy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
