'use client'

import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { Committee, Decision, Meeting } from '@/features/governance/types'
import { apiRequest } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

interface LogProps {
  decisions: Decision[]
  committees: Committee[]
  meetings: Meeting[]
  onChanged: () => Promise<void>
}

/** GOV-1: what was decided, by which committee, when and why. */
export function DecisionLog({ decisions, committees, meetings, onChanged }: LogProps) {
  const { dict, format, locale } = useI18n()
  const g = dict.governance
  const copy = g.decisions
  const { canEdit } = usePermissions()
  const [editing, setEditing] = useState<Decision | 'new' | null>(null)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{copy.description}</p>
        {canEdit && committees.length > 0 && (
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" className="size-4" />
            {copy.add}
          </Button>
        )}
      </div>
      {decisions.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <ol className="space-y-3">
          {decisions.map((decision) => (
            <li key={decision.id} className="space-y-2 rounded-lg border border-border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="font-medium text-balance">
                  <span className="tabular-nums">{decision.code}</span> {decision.summary}
                </h2>
                {canEdit && (
                  <Button size="sm" variant="outline" onClick={() => setEditing(decision)}>
                    {g.edit}
                  </Button>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {decision.committeeName} · <time dateTime={decision.decidedOn}>{formatDate(decision.decidedOn, locale)}</time>
                {decision.meetingDate ? ` · ${format(copy.meetingOn, { date: formatDate(decision.meetingDate, locale) })}` : ''}
              </p>
              {decision.rationale && (
                <p className="text-sm">
                  <span className="font-medium">{copy.rationale}: </span>
                  {decision.rationale}
                </p>
              )}
              <p className="text-xs text-muted-foreground">{format(copy.recordedBy, { name: decision.recordedBy })}</p>
            </li>
          ))}
        </ol>
      )}
      {editing && (
        <DecisionDialog
          decision={editing === 'new' ? null : editing}
          committees={committees}
          meetings={meetings}
          onClose={() => setEditing(null)}
          onChanged={onChanged}
        />
      )}
    </div>
  )
}

function DecisionDialog({
  decision,
  committees,
  meetings,
  onClose,
  onChanged,
}: {
  decision: Decision | null
  committees: Committee[]
  meetings: Meeting[]
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format, locale } = useI18n()
  const g = dict.governance
  const copy = g.decisions
  const [values, setValues] = useState({
    committeeId: decision?.committeeId ?? committees[0]?.id ?? '',
    meetingId: decision?.meetingId ?? '',
    decidedOn: decision?.decidedOn ?? '',
    summary: decision?.summary ?? '',
    rationale: decision?.rationale ?? '',
  })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const committeeMeetings = meetings.filter((meeting) => meeting.committeeId === values.committeeId)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!values.committeeId || !values.decidedOn || !values.summary.trim()) return setError(copy.form.required)
    setError('')
    setSubmitting(true)
    const body = {
      committeeId: values.committeeId,
      meetingId: values.meetingId || null,
      decidedOn: values.decidedOn,
      summary: values.summary.trim(),
      rationale: values.rationale.trim(),
    }
    try {
      const saved = decision
        ? await apiRequest<Decision>(`/governance/decisions/${decision.id}`, { method: 'PUT', body })
        : await apiRequest<Decision>('/governance/decisions', { method: 'POST', body })
      toast.success(format(copy.savedToast, { code: saved.code }))
      await onChanged()
      onClose()
    } catch {
      setError(g.failed)
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{decision ? format(copy.form.titleEdit, { code: decision.code }) : copy.form.titleNew}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="decision-committee" label={copy.committee}>
              <NativeSelect
                id="decision-committee"
                value={values.committeeId}
                onChange={(event) => setValues((v) => ({ ...v, committeeId: event.target.value, meetingId: '' }))}
              >
                {committees.map((committee) => (
                  <option key={committee.id} value={committee.id}>
                    {committee.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="decision-meeting" label={copy.meeting}>
              <NativeSelect id="decision-meeting" value={values.meetingId} onChange={(event) => setValues((v) => ({ ...v, meetingId: event.target.value }))}>
                <option value="">{copy.noMeeting}</option>
                {committeeMeetings.map((meeting) => (
                  <option key={meeting.id} value={meeting.id}>
                    {format(copy.meetingOn, { date: formatDate(meeting.heldOn, locale) })}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <FormField id="decision-date" label={copy.decidedOn}>
            <Input id="decision-date" type="date" value={values.decidedOn} onChange={(event) => setValues((v) => ({ ...v, decidedOn: event.target.value }))} />
          </FormField>
          <FormField id="decision-summary" label={copy.summary}>
            <Textarea id="decision-summary" rows={2} maxLength={1000} value={values.summary} onChange={(event) => setValues((v) => ({ ...v, summary: event.target.value }))} />
          </FormField>
          <FormField id="decision-rationale" label={copy.rationale}>
            <Textarea id="decision-rationale" rows={3} maxLength={2000} value={values.rationale} onChange={(event) => setValues((v) => ({ ...v, rationale: event.target.value }))} />
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {g.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {g.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
