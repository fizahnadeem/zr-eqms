'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { OutcomePatch } from '@/features/outcomes/types'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

export interface OutcomeEditTarget {
  kind: 'peos' | 'plos' | 'clos'
  id: string
  code: string
  statement: string
  /** Absent for a PEO, which has no target. */
  target?: number
}

/** Phase 11: change an outcome's statement and (PLO, CLO) target. The server audits it and refuses a CLO whose
 * course file is approved. */
export function OutcomeEditDialog({
  outcome,
  onSave,
  onOpenChange,
}: {
  outcome: OutcomeEditTarget
  onSave: (outcome: OutcomeEditTarget, patch: OutcomePatch) => Promise<void>
  onOpenChange: (open: boolean) => void
}) {
  const { dict, format } = useI18n()
  const copy = dict.outcomes.edit
  const [statement, setStatement] = useState(outcome.statement)
  const [target, setTarget] = useState(outcome.target === undefined ? '' : String(outcome.target))
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const hasTarget = outcome.target !== undefined

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = Number(target)
    if (!statement.trim() || (hasTarget && (!Number.isInteger(value) || value < 1 || value > 100))) return setError(copy.incomplete)
    setBusy(true)
    try {
      await onSave(outcome, hasTarget ? { statement: statement.trim(), target: value } : { statement: statement.trim() })
      toast.success(format(copy.saved, { code: outcome.code }))
      onOpenChange(false)
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'course_file_locked' ? copy.locked : copy.failed)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{format(copy.title, { code: outcome.code })}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <FormField id="outcome-statement" label={copy.statement}>
            <Textarea id="outcome-statement" rows={3} maxLength={1000} value={statement} onChange={(event) => { setStatement(event.target.value); setError(undefined) }} />
          </FormField>
          {hasTarget && (
            <FormField id="outcome-target" label={copy.target} hint={copy.targetHint}>
              <Input id="outcome-target" type="number" min={1} max={100} step={1} inputMode="numeric" className="w-28" value={target} onChange={(event) => { setTarget(event.target.value); setError(undefined) }} />
            </FormField>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{copy.cancel}</Button>
            <Button type="submit" disabled={busy}>{busy ? copy.saving : copy.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
