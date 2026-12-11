'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { EvidenceLink } from '@/components/shared/evidence-link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const CODE = /^EV-\d{3,6}$/

interface ChecklistEvidenceProps {
  itemKey: string
  itemLabel: string
  code: string | null | undefined
  disabled: boolean
  onSave: (key: string, code: string) => Promise<void>
}

/** Phase 11: a checklist item points at the evidence record that shows it, one click from the file. */
export function ChecklistEvidence({ itemKey, itemLabel, code, disabled, onSave }: ChecklistEvidenceProps) {
  const { dict, format } = useI18n()
  const copy = dict.courseFiles.detail
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(code ?? '')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const id = `evidence-${itemKey}`

  async function save(next: string) {
    setBusy(true)
    try {
      await onSave(itemKey, next)
      toast.success(next ? copy.evidenceSaved : copy.evidenceRemoved)
      setEditing(false)
      setError(undefined)
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'evidence_not_found' ? format(copy.evidenceMissing, { code: next }) : copy.changeFailed)
    } finally {
      setBusy(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = value.trim().toUpperCase()
    if (!CODE.test(next)) return setError(copy.evidenceInvalid)
    void save(next)
  }

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {code && <EvidenceLink code={code} />}
        {!disabled && (
          <Button type="button" variant="ghost" size="sm" aria-label={format(copy.evidenceFor, { item: itemLabel })} onClick={() => { setValue(code ?? ''); setEditing(true) }}>
            {code ? copy.changeEvidence : copy.linkEvidence}
          </Button>
        )}
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex w-full flex-wrap items-start gap-2 sm:w-auto">
      <label htmlFor={id} className="sr-only">{format(copy.evidenceFor, { item: itemLabel })}</label>
      <Input
        id={id}
        value={value}
        dir="ltr"
        placeholder="EV-001"
        maxLength={9}
        className="h-8 w-28 font-mono"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => { setValue(event.target.value); setError(undefined) }}
      />
      <Button type="submit" size="sm" disabled={busy}>{copy.saveEvidence}</Button>
      {code && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void save('')}>{copy.removeEvidence}</Button>}
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>{copy.cancel}</Button>
      {error && <p id={`${id}-error`} role="alert" className="basis-full text-xs text-destructive">{error}</p>}
    </form>
  )
}
