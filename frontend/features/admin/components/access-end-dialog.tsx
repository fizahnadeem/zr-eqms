'use client'

import { useState, type FormEvent } from 'react'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { AdminUser } from '@/features/admin/types'
import { accessEndProblem } from '@/features/admin/utils'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

interface AccessEndDialogProps {
  user: AdminUser
  onSave: (user: AdminUser, accessExpiresOn: string | null) => Promise<void>
  onOpenChange: (open: boolean) => void
}

/** Phase 9: set, extend or remove a person's last day of access. External Reviewers always keep one. */
export function AccessEndDialog({ user, onSave, onOpenChange }: AccessEndDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.admin.accessEnd
  const reviewer = user.role === 'externalReviewer'
  const [day, setDay] = useState(user.accessExpiresOn ?? '')
  const [noEnd, setNoEnd] = useState(!reviewer && user.accessExpiresOn === null)
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const problem = noEnd ? null : accessEndProblem(day, user.role, false) ?? (day ? null : 'required')
    if (problem) return setError(copy.problems[problem])
    setSaving(true)
    try {
      await onSave(user, noEnd ? null : day)
      onOpenChange(false)
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code.startsWith('access_end') ? copy.problems.range : copy.failed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{format(copy.title, { name: user.name })}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <FormField id="access-end-day" label={copy.label} hint={reviewer ? copy.reviewerRule : undefined} error={error}>
            <Input
              id="access-end-day"
              type="date"
              value={day}
              disabled={noEnd}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setDay(event.target.value)
                setError(undefined)
              }}
            />
          </FormField>
          {!reviewer && (
            <div className="flex items-center gap-2">
              <Checkbox id="access-end-none" checked={noEnd} onCheckedChange={(checked) => setNoEnd(checked === true)} />
              <Label htmlFor="access-end-none">{copy.noEnd}</Label>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={saving}>
              {copy.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
