'use client'

import { CircleAlert, CircleCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { FindingDetail } from '@/features/audits/types'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

interface VerifyPanelProps {
  finding: FindingDetail
  canApprove: boolean
  onClose: (note: string) => Promise<void>
  onReopen: (note: string) => Promise<void>
}

/** AUD-1 steps 4 and 5: what is still needed before closing, then an approver verifies and closes, or reopens. */
export function VerifyPanel({ finding, canApprove, onClose, onReopen }: VerifyPanelProps) {
  const { dict } = useI18n()
  const copy = dict.audits.verify
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const closed = finding.status === 'closed'
  const actionsDone = finding.actions.length > 0 && finding.actions.every((action) => action.status === 'done')
  const kpi = finding.source.type === 'kpi'
  const effective = !kpi || Boolean(finding.source.measuredSinceRaised && finding.source.onTarget)
  const checks = [
    { ok: actionsDone, label: finding.actions.length === 0 ? copy.needActions : actionsDone ? copy.actionsDone : copy.actionsOpen },
    ...(kpi ? [{ ok: effective, label: effective ? copy.kpiMet : finding.source.measuredSinceRaised ? copy.kpiStillMissed : copy.kpiNotMeasured }] : []),
  ]

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!note.trim()) return setError(copy.noteRequired)
    setBusy(true)
    try {
      await (closed ? onReopen(note.trim()) : onClose(note.trim()))
      toast.success(closed ? copy.reopened : copy.closed)
      setNote('')
      setError(undefined)
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : ''
      setError(code === 'actions_open' ? copy.actionsOpen : code === 'effectiveness_not_shown' ? copy.kpiNotMeasured : copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby={`verify-${finding.id}`} className="space-y-3 rounded-lg border border-border bg-muted/40 p-4">
      <h3 id={`verify-${finding.id}`} className="text-sm font-semibold">{closed ? copy.closedTitle : copy.title}</h3>
      {closed ? (
        <p className="text-sm leading-relaxed">{finding.verificationNote}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {checks.map((check) => (
            <li key={check.label} className="flex items-start gap-2">
              {check.ok ? <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />}
              <span>
                <span className="sr-only">{check.ok ? copy.done : copy.notDone}: </span>
                {check.label}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canApprove ? (
        <form onSubmit={handleSubmit} noValidate className="space-y-2">
          <Label htmlFor={`verify-note-${finding.id}`}>{closed ? copy.reopenNote : copy.note}</Label>
          <Textarea id={`verify-note-${finding.id}`} rows={2} value={note} maxLength={2000} onChange={(event) => { setNote(event.target.value); setError(undefined) }} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" variant={closed ? 'outline' : 'default'} disabled={busy || (!closed && !(actionsDone && effective))}>
            {closed ? copy.reopen : copy.close}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">{copy.approverOnly}</p>
      )}
    </section>
  )
}
