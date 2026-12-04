'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/lib/i18n/i18n-context'

/** AUD-1 step 2: the root cause, written by a person. */
export function RootCauseForm({ findingId, rootCause, editable, onSave }: { findingId: string; rootCause: string; editable: boolean; onSave: (text: string) => Promise<void> }) {
  const { dict } = useI18n()
  const copy = dict.audits.rootCause
  const [text, setText] = useState(rootCause)
  const [busy, setBusy] = useState(false)
  const id = `root-cause-${findingId}`

  if (!editable) {
    return (
      <section aria-labelledby={`${id}-heading`} className="space-y-1">
        <h3 id={`${id}-heading`} className="text-sm font-semibold">{copy.title}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{rootCause || copy.none}</p>
      </section>
    )
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      await onSave(text.trim())
      toast.success(copy.saved)
    } catch {
      toast.error(copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <Label htmlFor={id} className="text-sm font-semibold">{copy.title}</Label>
      <p className="text-xs text-muted-foreground">{copy.hint}</p>
      <Textarea id={id} rows={3} value={text} maxLength={2000} onChange={(event) => setText(event.target.value)} />
      <Button type="submit" variant="outline" size="sm" disabled={busy || text.trim() === rootCause}>{busy ? copy.saving : copy.save}</Button>
    </form>
  )
}
