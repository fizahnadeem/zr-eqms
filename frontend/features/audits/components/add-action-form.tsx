'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/lib/i18n/i18n-context'

/** AUD-1 step 2: plan a corrective action with an owner and a due date. */
export function AddActionForm({ findingId, onAdd }: { findingId: string; onAdd: (body: { title: string; ownerName: string; dueOn: string }) => Promise<void> }) {
  const { dict } = useI18n()
  const copy = dict.audits.addAction
  const [title, setTitle] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [dueOn, setDueOn] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const id = `new-action-${findingId}`

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim() || !ownerName.trim() || !dueOn) return setError(copy.incomplete)
    setBusy(true)
    try {
      await onAdd({ title: title.trim(), ownerName: ownerName.trim(), dueOn })
      toast.success(copy.added)
      setTitle('')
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
        <FormField id={`${id}-owner`} label={copy.owner}>
          <Input id={`${id}-owner`} value={ownerName} maxLength={200} onChange={(event) => setOwnerName(event.target.value)} />
        </FormField>
        <FormField id={`${id}-due`} label={copy.due}>
          <Input id={`${id}-due`} type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
        </FormField>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? copy.adding : copy.submit}</Button>
    </form>
  )
}
