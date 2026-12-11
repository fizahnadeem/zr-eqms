'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ActionInput } from '@/features/audits/types'
import { useActionOwners } from '@/features/audits/use-audits'
import { useI18n } from '@/lib/i18n/i18n-context'

const OTHER = '__other__'

/** AUD-1 step 2: plan a corrective action with an owner and a due date. Phase 11: the owner is an account when
 * possible (they get a reminder email a week before the due date); a typed name stays for anyone without one. */
export function AddActionForm({ findingId, onAdd }: { findingId: string; onAdd: (body: ActionInput) => Promise<void> }) {
  const { dict } = useI18n()
  const copy = dict.audits.addAction
  const { owners, failed } = useActionOwners()
  const [title, setTitle] = useState('')
  const [owner, setOwner] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [dueOn, setDueOn] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const id = `new-action-${findingId}`
  const typed = failed || owner === OTHER

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const who = typed ? { ownerName: ownerName.trim() } : { ownerId: owner }
    if (!title.trim() || !(who.ownerName || who.ownerId) || !dueOn) return setError(copy.incomplete)
    setBusy(true)
    try {
      await onAdd({ title: title.trim(), dueOn, ...who })
      toast.success(copy.added)
      setTitle('')
      setOwner('')
      setOwnerName('')
      setDueOn('')
      setError(undefined)
    } catch {
      setError(copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 rounded-lg border border-dashed border-border p-4">
      <p className="text-sm font-medium">{copy.title}</p>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_10rem]">
        <FormField id={`${id}-title`} label={copy.action}>
          <Input id={`${id}-title`} value={title} maxLength={500} onChange={(event) => setTitle(event.target.value)} />
        </FormField>
        {failed ? (
          <FormField id={`${id}-owner-name`} label={copy.owner}>
            <Input id={`${id}-owner-name`} value={ownerName} maxLength={200} onChange={(event) => setOwnerName(event.target.value)} />
          </FormField>
        ) : (
          <FormField id={`${id}-owner`} label={copy.owner}>
            <NativeSelect id={`${id}-owner`} value={owner} disabled={owners === null} onChange={(event) => setOwner(event.target.value)}>
              <option value="">{owners === null ? dict.common.loading : copy.choose}</option>
              {(owners ?? []).map((option) => (
                <option key={option.id} value={option.id}>{option.name}</option>
              ))}
              <option value={OTHER}>{copy.other}</option>
            </NativeSelect>
          </FormField>
        )}
        <FormField id={`${id}-due`} label={copy.due}>
          <Input id={`${id}-due`} type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
        </FormField>
      </div>
      {!failed && owner === OTHER && (
        <FormField id={`${id}-owner-name`} label={copy.otherName}>
          <Input id={`${id}-owner-name`} value={ownerName} maxLength={200} onChange={(event) => setOwnerName(event.target.value)} />
        </FormField>
      )}
      <p className="text-xs text-muted-foreground">{failed ? copy.ownersFailed : copy.reminderHint}</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? copy.adding : copy.submit}</Button>
    </form>
  )
}
