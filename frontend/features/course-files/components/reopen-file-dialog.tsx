'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Phase 11: an approver reopens an approved course file with a note; the server audits it. */
export function ReopenFileDialog({ onReopen, onOpenChange }: { onReopen: (note: string) => Promise<void>; onOpenChange: (open: boolean) => void }) {
  const { dict } = useI18n()
  const copy = dict.courseFiles.detail
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (note.trim().length < 3) return setError(copy.reopenNoteHint)
    setBusy(true)
    try {
      await onReopen(note.trim())
      toast.success(copy.reopened)
      onOpenChange(false)
    } catch {
      setError(copy.reopenFailed)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{copy.reopenTitle}</DialogTitle>
            <DialogDescription>{copy.reopenDescription}</DialogDescription>
          </DialogHeader>
          <FormField id="reopen-note" label={copy.reopenNote} hint={copy.reopenNoteHint}>
            <Textarea id="reopen-note" rows={3} maxLength={1000} value={note} onChange={(event) => { setNote(event.target.value); setError(undefined) }} />
          </FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{copy.cancel}</Button>
            <Button type="submit" disabled={busy}>{busy ? copy.reopening : copy.reopenConfirm}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
