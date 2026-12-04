'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { EvidenceLink } from '@/components/shared/evidence-link'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ActionStatus, CorrectiveAction } from '@/features/audits/types'
import type { ActionPatch } from '@/features/audits/use-audits'
import { ACTION_STATUSES, ACTION_STATUS_TONE, EVIDENCE_CODE } from '@/features/audits/utils'
import { ApiError } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

interface ActionRowProps {
  action: CorrectiveAction
  editable: boolean
  onUpdate: (patch: ActionPatch) => Promise<void>
}

/** AUD-1 step 3: an action is done only with evidence, the code of an evidence record that shows it. */
export function ActionRow({ action, editable, onUpdate }: ActionRowProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.audits.actions
  const [status, setStatus] = useState<ActionStatus>(action.status)
  const [evidence, setEvidence] = useState(action.evidenceCode ?? '')
  const [note, setNote] = useState(action.completionNote)
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const id = `action-${action.id}`
  const changed = status !== action.status || evidence.trim() !== (action.evidenceCode ?? '') || note.trim() !== action.completionNote

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const code = evidence.trim().toUpperCase()
    if (code && !EVIDENCE_CODE.test(code)) return setError(copy.evidenceFormat)
    if (status === 'done' && !code) return setError(copy.evidenceRequired)
    setBusy(true)
    try {
      await onUpdate({
        status,
        ...(code && code !== action.evidenceCode ? { evidenceCode: code } : {}),
        ...(note.trim() !== action.completionNote ? { completionNote: note.trim() } : {}),
      })
      toast.success(copy.saved)
      setError(undefined)
    } catch (failure) {
      const reason = failure instanceof ApiError ? failure.code : ''
      setError(reason === 'evidence_not_found' ? format(copy.evidenceNotFound, { code }) : reason === 'evidence_required' ? copy.evidenceRequired : copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="space-y-3 rounded-lg border border-border p-4" aria-label={action.title}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{action.title}</p>
          <p className="text-sm text-muted-foreground">
            {format(copy.ownerDue, { owner: action.ownerName, date: formatDate(action.dueOn, locale) })}
            {action.overdue && <span className="ms-2 font-medium text-destructive">{copy.overdue}</span>}
          </p>
        </div>
        <StatusBadge tone={ACTION_STATUS_TONE[action.status]}>{dict.audits.actionStatus[action.status]}</StatusBadge>
      </div>
      {action.evidenceCode && (
        <p className="text-sm">
          {copy.evidence}: <EvidenceLink code={action.evidenceCode} />
        </p>
      )}
      {action.completedBy && (
        <p className="text-xs text-muted-foreground">{format(copy.completedBy, { name: action.completedBy, date: formatDate((action.completedAt ?? '').slice(0, 10), locale) })}</p>
      )}
      {editable && (
        <form onSubmit={handleSubmit} noValidate className="grid gap-3 sm:grid-cols-[10rem_10rem_minmax(0,1fr)_auto] sm:items-end">
          <FormField id={`${id}-status`} label={copy.status}>
            <NativeSelect id={`${id}-status`} value={status} onChange={(event) => setStatus(event.target.value as ActionStatus)}>
              {ACTION_STATUSES.map((option) => (
                <option key={option} value={option}>{dict.audits.actionStatus[option]}</option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id={`${id}-evidence`} label={copy.evidence}>
            <Input id={`${id}-evidence`} dir="ltr" placeholder="EV-001" value={evidence} onChange={(event) => { setEvidence(event.target.value); setError(undefined) }} />
          </FormField>
          <FormField id={`${id}-note`} label={copy.note}>
            <Input id={`${id}-note`} value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} />
          </FormField>
          <Button type="submit" variant="outline" disabled={busy || !changed}>{busy ? copy.saving : copy.save}</Button>
          {error && <p role="alert" className="text-sm text-destructive sm:col-span-4">{error}</p>}
        </form>
      )}
    </li>
  )
}
