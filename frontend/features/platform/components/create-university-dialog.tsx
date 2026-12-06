'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { platformRequest } from '@/features/platform/api'
import { PLAN_CODES, SLUG_PATTERN, type PlanCode, type PlatformUniversity, type Regulator, type UniversityInput } from '@/features/platform/types'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const emailSchema = z.email()
const EMPTY: UniversityInput = { name: '', slug: '', primaryRegulatorId: '', plan: 'basic', adminEmail: '', adminName: '' }

interface CreateUniversityDialogProps {
  regulators: Regulator[]
  onOpenChange: (open: boolean) => void
  onCreated: (university: PlatformUniversity) => void
}

/** REG-1: a new university with its primary regulator; its first administrator is invited by email. */
export function CreateUniversityDialog({ regulators, onOpenChange, onCreated }: CreateUniversityDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.platform.createUniversity
  const [values, setValues] = useState<UniversityInput>(EMPTY)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const set = (key: Exclude<keyof UniversityInput, 'plan'>) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }))

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = { ...values, name: values.name.trim(), slug: values.slug.trim(), adminName: values.adminName.trim() }
    if (Object.values(body).some((value) => !value.trim())) return setError(copy.required)
    if (!SLUG_PATTERN.test(body.slug)) return setError(copy.slugInvalid)
    const email = emailSchema.safeParse(body.adminEmail.trim())
    if (!email.success) return setError(dict.platform.signIn.invalidEmail)
    setError('')
    setSubmitting(true)
    try {
      const created = await platformRequest<PlatformUniversity>('/universities', {
        method: 'POST',
        body: { ...body, adminEmail: email.data },
      })
      toast.success(format(copy.created, { name: created.name, email: email.data }))
      onCreated(created)
      onOpenChange(false)
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : ''
      setError(code === 'slug_exists' ? copy.slugTaken : code === 'email_unavailable' ? copy.emailTaken : copy.failed)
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
          <FormField id="university-name" label={copy.name}>
            <Input id="university-name" value={values.name} onChange={set('name')} maxLength={200} />
          </FormField>
          <FormField id="university-slug" label={copy.slug} hint={copy.slugHint}>
            <Input
              id="university-slug"
              dir="ltr"
              value={values.slug}
              onChange={set('slug')}
              maxLength={60}
              aria-describedby="university-slug-hint"
            />
          </FormField>
          <FormField id="university-primary" label={copy.primary}>
            <NativeSelect id="university-primary" value={values.primaryRegulatorId} onChange={set('primaryRegulatorId')}>
              <option value="">{copy.choose}</option>
              {regulators.map((regulator) => (
                <option key={regulator.id} value={regulator.id}>
                  {`${regulator.name} (${regulator.region})`}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="university-plan" label={copy.plan}>
            <NativeSelect
              id="university-plan"
              value={values.plan}
              onChange={(event) => setValues((current) => ({ ...current, plan: event.target.value as PlanCode }))}
            >
              {PLAN_CODES.map((code) => (
                <option key={code} value={code}>
                  {dict.plan.names[code]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="university-admin-name" label={copy.adminName}>
            <Input id="university-admin-name" value={values.adminName} onChange={set('adminName')} maxLength={200} />
          </FormField>
          <FormField id="university-admin-email" label={copy.adminEmail}>
            <Input
              id="university-admin-email"
              type="email"
              dir="ltr"
              value={values.adminEmail}
              onChange={set('adminEmail')}
              maxLength={320}
            />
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
              {copy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
