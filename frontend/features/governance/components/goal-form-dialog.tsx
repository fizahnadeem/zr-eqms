'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useActionOwners } from '@/features/audits/use-audits'
import { GOAL_STATUSES, goalChanged, type GoalInput, type GoalStatus, type GoalUpdate, type StrategicGoal } from '@/features/governance/strategy'
import { useI18n } from '@/lib/i18n/i18n-context'

const OTHER = '__other__'

/** GOV-1 strategy: add a goal, or edit one (status included). The owner is an account when possible. */
export function GoalFormDialog({
  goal,
  onAdd,
  onUpdate,
  onStale,
  onOpenChange,
}: {
  goal: StrategicGoal | null
  onAdd: (body: GoalInput) => Promise<StrategicGoal>
  onUpdate: (id: string, body: GoalUpdate) => Promise<StrategicGoal>
  /** Reloads the goals after a refused stale save, so the other person's change shows. */
  onStale: () => Promise<void>
  onOpenChange: (open: boolean) => void
}) {
  const { dict, format } = useI18n()
  const copy = dict.governance.strategy
  const form = copy.form
  const { owners, failed } = useActionOwners()
  const [title, setTitle] = useState(goal?.title ?? '')
  const [description, setDescription] = useState(goal?.description ?? '')
  const [owner, setOwner] = useState(goal ? (goal.ownerId ?? OTHER) : '')
  const [ownerName, setOwnerName] = useState(goal && !goal.ownerId ? goal.ownerName : '')
  const [startsOn, setStartsOn] = useState(goal?.startsOn ?? '')
  const [endsOn, setEndsOn] = useState(goal?.endsOn ?? '')
  const [status, setStatus] = useState<GoalStatus>(goal?.status ?? 'active')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const typed = failed || owner === OTHER

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const who = typed ? { ownerName: ownerName.trim() } : { ownerId: owner }
    if (!title.trim() || !(who.ownerName || who.ownerId)) return setError(form.incomplete)
    if (startsOn && endsOn && endsOn <= startsOn) return setError(form.period)
    const body: GoalInput = { title: title.trim(), description: description.trim(), startsOn: startsOn || null, endsOn: endsOn || null, ...who }
    setBusy(true)
    try {
      if (goal) {
        await onUpdate(goal.id, { ...body, status, updatedAt: goal.updatedAt })
        toast.success(format(form.saved, { code: goal.code }))
      } else {
        const added = await onAdd(body)
        toast.success(format(form.added, { code: added.code }))
      }
      onOpenChange(false)
    } catch (failure) {
      if (goal && goalChanged(failure)) {
        // Reopening shows the other person's change; saving over it would undo that change unseen.
        toast.error(format(form.changedElsewhere, { code: goal.code }))
        onOpenChange(false)
        await onStale()
        return
      }
      setError(form.failed)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{goal ? format(form.editTitle, { code: goal.code }) : form.addTitle}</DialogTitle>
            <DialogDescription>{form.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="goal-title" label={form.title} className="sm:col-span-2">
              <Input id="goal-title" value={title} maxLength={300} onChange={(event) => setTitle(event.target.value)} />
            </FormField>
            <FormField id="goal-description" label={form.details} className="sm:col-span-2">
              <Textarea id="goal-description" rows={3} value={description} maxLength={4000} onChange={(event) => setDescription(event.target.value)} />
            </FormField>
            {failed ? (
              <FormField id="goal-owner-name" label={form.owner}>
                <Input id="goal-owner-name" value={ownerName} maxLength={200} onChange={(event) => setOwnerName(event.target.value)} />
              </FormField>
            ) : (
              <FormField id="goal-owner" label={form.owner}>
                <NativeSelect id="goal-owner" value={owner} disabled={owners === null} onChange={(event) => setOwner(event.target.value)}>
                  <option value="">{owners === null ? dict.common.loading : form.choose}</option>
                  {(owners ?? []).map((option) => (
                    <option key={option.id} value={option.id}>{option.name}</option>
                  ))}
                  {goal?.ownerId && owners && !owners.some((option) => option.id === goal.ownerId) && (
                    <option value={goal.ownerId}>{goal.ownerName}</option>
                  )}
                  <option value={OTHER}>{form.other}</option>
                </NativeSelect>
              </FormField>
            )}
            {goal && (
              <FormField id="goal-status" label={form.status}>
                <NativeSelect id="goal-status" value={status} onChange={(event) => setStatus(event.target.value as GoalStatus)}>
                  {GOAL_STATUSES.map((value) => (
                    <option key={value} value={value}>{copy.status[value]}</option>
                  ))}
                </NativeSelect>
              </FormField>
            )}
            {!failed && owner === OTHER && (
              <FormField id="goal-owner-name" label={form.otherName} className="sm:col-span-2">
                <Input id="goal-owner-name" value={ownerName} maxLength={200} onChange={(event) => setOwnerName(event.target.value)} />
              </FormField>
            )}
            <FormField id="goal-starts" label={form.startsOn}>
              <Input id="goal-starts" type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
            </FormField>
            <FormField id="goal-ends" label={form.endsOn}>
              <Input id="goal-ends" type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
            </FormField>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={busy}>{busy ? form.saving : form.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
