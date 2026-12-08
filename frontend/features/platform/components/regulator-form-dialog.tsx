'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { platformRequest } from '@/features/platform/api'
import { REGULATOR_CODE_PATTERN, type Regulator, type RegulatorInput } from '@/features/platform/types'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const WEBSITE = /^(https:\/\/\S+)?$/

interface RegulatorFormDialogProps {
  /** Given: edit its details (the code stays). Missing: add a new regulator. */
  regulator?: Regulator
  onOpenChange: (open: boolean) => void
  onSaved: (regulator: Regulator) => void
}

/** REG-1: add a regulator to the catalogue, or edit one's details. */
export function RegulatorFormDialog({ regulator, onOpenChange, onSaved }: RegulatorFormDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.platform.regulatorForm
  const [values, setValues] = useState<RegulatorInput>({
    code: regulator?.code ?? '',
    name: regulator?.name ?? '',
    region: regulator?.region ?? '',
    scope: regulator?.scope ?? '',
    website: regulator?.website ?? '',
    notes: regulator?.notes ?? '',
  })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const set = (key: keyof RegulatorInput) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }))

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()])) as RegulatorInput
    if (!body.code || !body.name || !body.region) return setError(copy.required)
    if (!regulator && !REGULATOR_CODE_PATTERN.test(body.code)) return setError(copy.codeInvalid)
    if (!WEBSITE.test(body.website)) return setError(copy.websiteInvalid)
    setError('')
    setSubmitting(true)
    try {
      const { code, ...details } = body
      const saved = regulator
        ? await platformRequest<Regulator>(`/regulators/${regulator.id}`, { method: 'PATCH', body: details })
        : await platformRequest<Regulator>('/regulators', { method: 'POST', body: { code, ...details } })
      toast.success(regulator ? copy.saved : format(copy.created, { name: saved.name }))
      onSaved(saved)
      onOpenChange(false)
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : ''
      setError(code === 'regulator_code_exists' ? copy.codeTaken : copy.failed)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{regulator ? dict.platform.regulator.edit : copy.title}</DialogTitle>
            {!regulator && <DialogDescription>{copy.description}</DialogDescription>}
          </DialogHeader>
          {!regulator && (
            <FormField id="regulator-code" label={copy.code} hint={copy.codeHint}>
              <Input
                id="regulator-code"
                dir="ltr"
                value={values.code}
                onChange={set('code')}
                maxLength={40}
                aria-describedby="regulator-code-hint"
              />
            </FormField>
          )}
          <FormField id="regulator-name" label={copy.name}>
            <Input id="regulator-name" value={values.name} onChange={set('name')} maxLength={200} />
          </FormField>
          <FormField id="regulator-region" label={copy.region}>
            <Input id="regulator-region" value={values.region} onChange={set('region')} maxLength={100} />
          </FormField>
          <FormField id="regulator-scope" label={copy.scope}>
            <Input
              id="regulator-scope"
              value={values.scope}
              placeholder={copy.scopePlaceholder}
              onChange={set('scope')}
              maxLength={200}
            />
          </FormField>
          <FormField id="regulator-website" label={copy.website} hint={copy.websiteHint}>
            <Input
              id="regulator-website"
              type="url"
              dir="ltr"
              value={values.website}
              onChange={set('website')}
              maxLength={300}
              aria-describedby="regulator-website-hint"
            />
          </FormField>
          <FormField id="regulator-notes" label={copy.notes}>
            <Textarea id="regulator-notes" value={values.notes} onChange={set('notes')} maxLength={2000} rows={3} />
          </FormField>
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
              {regulator ? copy.save : copy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
