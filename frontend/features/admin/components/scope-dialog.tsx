'use client'

import { useState, type FormEvent } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import type { AdminUser } from '@/features/admin/types'
import { useColleges } from '@/features/admin/use-colleges'
import { useI18n } from '@/lib/i18n/i18n-context'

export interface ScopeInput {
  collegeId?: string | null
  programIds?: string[]
}

interface ScopeDialogProps {
  user: AdminUser
  onSave: (user: AdminUser, scope: ScopeInput) => Promise<void>
  onOpenChange: (open: boolean) => void
}

/** Roles whose scope an administrator sets (phase 11): a Dean's college, a Programme Coordinator's programmes. */
export const SCOPED_ROLES = new Set(['dean', 'programCoordinator'])

/** Phase 11, role scoping: a Dean gets one college; a Programme Coordinator gets programmes. */
export function ScopeDialog({ user, onSave, onOpenChange }: ScopeDialogProps) {
  const { dict, format } = useI18n()
  const copy = dict.admin.scope
  const data = useColleges()
  const dean = user.role === 'dean'
  const [collegeId, setCollegeId] = useState(user.collegeId ?? '')
  const [programIds, setProgramIds] = useState<string[]>(user.programIds ?? [])
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    try {
      await onSave(user, dean ? { collegeId: collegeId || null } : { programIds })
      onOpenChange(false)
    } catch {
      setError(copy.failed)
    } finally {
      setSaving(false)
    }
  }

  function toggle(id: string, on: boolean) {
    setProgramIds((current) => (on ? [...current, id] : current.filter((p) => p !== id)))
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{format(copy.title, { name: user.name })}</DialogTitle>
            <DialogDescription>{dean ? copy.deanDescription : copy.coordinatorDescription}</DialogDescription>
          </DialogHeader>
          {data.state === 'error' && <ErrorState onRetry={() => void data.reload()} />}
          {data.state === 'loading' && (
            <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>
          )}
          {data.state === 'ready' && dean && (
            data.colleges.length === 0 ? (
              <p className="text-sm text-muted-foreground">{copy.noColleges}</p>
            ) : (
              <FormField id="scope-college" label={copy.college}>
                <NativeSelect id="scope-college" value={collegeId} onChange={(e) => setCollegeId(e.target.value)}>
                  <option value="">{copy.noCollege}</option>
                  {data.colleges.map((college) => (
                    <option key={college.id} value={college.id}>
                      {college.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            )
          )}
          {data.state === 'ready' && !dean && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{copy.programs}</legend>
              {data.programs.length === 0 ? (
                <p className="text-sm text-muted-foreground">{copy.noPrograms}</p>
              ) : (
                data.programs.map((program) => (
                  <div key={program.id} className="flex items-center gap-2">
                    <Checkbox
                      id={`scope-program-${program.id}`}
                      checked={programIds.includes(program.id)}
                      onCheckedChange={(checked) => toggle(program.id, checked === true)}
                    />
                    <Label htmlFor={`scope-program-${program.id}`}>
                      {program.code} · {program.name}
                    </Label>
                  </div>
                ))
              )}
            </fieldset>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={saving || data.state !== 'ready'}>
              {copy.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
