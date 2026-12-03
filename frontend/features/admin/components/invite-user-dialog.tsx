'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'
import { ROLE_IDS, type RoleId } from '@/lib/permissions'
import type { InviteInput } from '@/lib/store/actions'

const emailSchema = z.email()

interface InviteUserDialogProps {
  onInvite: (input: InviteInput) => Promise<void> | void
  onOpenChange: (open: boolean) => void
}

/** AUTH-2: administrators invite a person with a role. The person signs in with an emailed single-use link. */
export function InviteUserDialog({ onInvite, onOpenChange }: InviteUserDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.admin.invite
  const [values, setValues] = useState<InviteInput>({ email: '', name: '', role: 'faculty', program: '' })
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({})
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = emailSchema.safeParse(values.email.trim().toLowerCase())
    const nextErrors = {
      name: values.name.trim() ? undefined : copy.nameRequired,
      email: email.success ? undefined : copy.emailInvalid,
    }
    setErrors(nextErrors)
    if (nextErrors.name || nextErrors.email || !email.success) return
    setSubmitting(true)
    try {
      await onInvite({ ...values, email: email.data, name: values.name.trim(), program: values.program.trim() })
      toast.success(format(copy.sent, { email: email.data }))
      onOpenChange(false)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'email_unavailable') setErrors({ email: copy.emailTaken })
      else toast.error(copy.failed)
    } finally {
      setSubmitting(false)
    }
  }

  const set = (key: keyof InviteInput) => (value: string) => setValues((current) => ({ ...current, [key]: value }))

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <FormField id="invite-name" label={copy.name} error={errors.name}>
            <Input
              id="invite-name"
              value={values.name}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? 'invite-name-error' : undefined}
              onChange={(event) => set('name')(event.target.value)}
            />
          </FormField>
          <FormField id="invite-email" label={copy.email} error={errors.email}>
            <Input
              id="invite-email"
              type="email"
              autoComplete="off"
              value={values.email}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? 'invite-email-error' : undefined}
              onChange={(event) => set('email')(event.target.value)}
            />
          </FormField>
          <FormField id="invite-role" label={copy.role}>
            <NativeSelect id="invite-role" value={values.role} onChange={(event) => set('role')(event.target.value as RoleId)}>
              {ROLE_IDS.map((id) => (
                <option key={id} value={id}>
                  {dict.shell.roles[id]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="invite-program" label={copy.program}>
            <Input id="invite-program" value={values.program} onChange={(event) => set('program')(event.target.value)} />
          </FormField>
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
