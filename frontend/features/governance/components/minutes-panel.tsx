'use client'

import { Lock, Plus, ShieldAlert } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { OwnerField, hasOwner, ownerBody, type OwnerValue } from '@/features/governance/components/owner-field'
import type { Committee, Meeting, MeetingAction, Person } from '@/features/governance/types'
import { MINUTES_MAX, actionTone, minutesStatusTone } from '@/features/governance/utils'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

interface PanelProps {
  meetings: Meeting[]
  committees: Committee[]
  people: Person[]
  onChanged: () => Promise<void>
}

/** GOV-1: meetings with their minutes (draft, then approved and final) and the actions agreed. */
export function MinutesPanel({ meetings, committees, people, onChanged }: PanelProps) {
  const { dict } = useI18n()
  const copy = dict.governance.minutes
  const { canEdit } = usePermissions()
  const [editing, setEditing] = useState<Meeting | 'new' | null>(null)
  const [addingTo, setAddingTo] = useState<Meeting | null>(null)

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
      {meetings.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <ul className="space-y-4">
          {meetings.map((meeting) => (
            <li key={meeting.id}>
              <MeetingCard meeting={meeting} onEdit={() => setEditing(meeting)} onAddAction={() => setAddingTo(meeting)} onChanged={onChanged} />
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <MeetingDialog
          meeting={editing === 'new' ? null : editing}
          committees={committees}
          onClose={() => setEditing(null)}
          onChanged={onChanged}
        />
      )}
      {addingTo && <ActionDialog meeting={addingTo} people={people} onClose={() => setAddingTo(null)} onChanged={onChanged} />}
    </div>
  )
}

function MeetingCard({
  meeting,
  onEdit,
  onAddAction,
  onChanged,
}: {
  meeting: Meeting
  onEdit: () => void
  onAddAction: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format, locale } = useI18n()
  const g = dict.governance
  const copy = g.minutes
  const { canEdit, canApprove } = usePermissions()
  const [busy, setBusy] = useState(false)
  const draft = meeting.minutesStatus === 'draft'

  async function run(work: () => Promise<unknown>, success: string) {
    setBusy(true)
    try {
      await work()
      toast.success(success)
      await onChanged()
    } catch (failure) {
      toast.error(failure instanceof ApiError && failure.code === 'minutes_empty' ? copy.empty : g.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article aria-labelledby={`meeting-${meeting.id}`} className="space-y-4 rounded-lg border border-border bg-card p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id={`meeting-${meeting.id}`} className="font-semibold text-balance">
            {meeting.committeeName} · <time dateTime={meeting.heldOn}>{formatDate(meeting.heldOn, locale)}</time>
          </h2>
          <p className="text-sm text-muted-foreground tabular-nums">{format(copy.attendeesLine, { count: meeting.attendees })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={minutesStatusTone(meeting.minutesStatus)} icon={draft ? undefined : Lock}>
            {copy.status[meeting.minutesStatus]}
          </StatusBadge>
          {draft && canEdit && (
            <Button size="sm" variant="outline" onClick={onEdit} disabled={busy}>
              {g.edit}
            </Button>
          )}
          {draft && canApprove && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void run(() => apiRequest(`/governance/meetings/${meeting.id}/approve`, { method: 'POST', body: {} }), copy.approvedToast)}
            >
              {copy.approve}
            </Button>
          )}
        </div>
      </header>
      <section className="space-y-1">
        <h3 className="text-sm font-medium">{copy.text}</h3>
        <p className="text-sm whitespace-pre-line text-muted-foreground">{meeting.minutes || copy.noText}</p>
      </section>
      {!draft && meeting.approvedBy && meeting.approvedAt && (
        <p className="text-xs text-muted-foreground">
          {format(copy.approvedBy, { name: meeting.approvedBy, date: formatDate(meeting.approvedAt.slice(0, 10), locale) })} · {copy.finalNote}
        </p>
      )}
      <section aria-labelledby={`actions-${meeting.id}`} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`actions-${meeting.id}`} className="text-sm font-medium">
            {copy.actions}
          </h3>
          {draft && canEdit && (
            <Button size="sm" variant="outline" onClick={onAddAction}>
              <Plus aria-hidden="true" className="size-4" />
              {copy.addAction}
            </Button>
          )}
        </div>
        {meeting.actions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noActions}</p>
        ) : (
          <ul className="divide-y divide-border">
            {meeting.actions.map((action) => (
              <ActionRow key={action.id} action={action} busy={busy} run={run} />
            ))}
          </ul>
        )}
      </section>
    </article>
  )
}

function ActionRow({
  action,
  busy,
  run,
}: {
  action: MeetingAction
  busy: boolean
  run: (work: () => Promise<unknown>, success: string) => Promise<void>
}) {
  const { dict, format, locale } = useI18n()
  const copy = dict.governance.minutes
  const { canEdit } = usePermissions()
  const mayToggle = canEdit || action.mine
  const label = action.status === 'done' ? copy.actionStatus.done : action.overdue ? copy.actionStatus.overdue : copy.actionStatus.todo
  const next = action.status === 'done' ? 'todo' : 'done'

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="block font-medium">{action.description}</span>
        <span className="block text-xs text-muted-foreground">
          {action.ownerName} · {format(copy.due, { date: formatDate(action.dueOn, locale) })}
          {action.status === 'done' && action.doneBy ? ` · ${format(copy.doneBy, { name: action.doneBy })}` : ''}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <StatusBadge tone={actionTone(action.status, action.overdue)}>{label}</StatusBadge>
        {mayToggle && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(() => apiRequest(`/governance/actions/${action.id}`, { method: 'PATCH', body: { status: next } }), copy.actionSaved)
            }
          >
            {next === 'done' ? copy.markDone : copy.reopen}
          </Button>
        )}
      </span>
    </li>
  )
}

/** The privacy notice the owner asked for: minutes text cannot be scrubbed by "Delete my data". */
function PrivacyNotice() {
  const { dict } = useI18n()
  return (
    <p role="note" className="flex gap-2 rounded-md border border-warning bg-warning-subtle px-3 py-2 text-sm">
      <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
      <span>{dict.governance.minutes.privacyNotice}</span>
    </p>
  )
}

function MeetingDialog({
  meeting,
  committees,
  onClose,
  onChanged,
}: {
  meeting: Meeting | null
  committees: Committee[]
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict } = useI18n()
  const g = dict.governance
  const copy = g.minutes
  const [values, setValues] = useState({
    committeeId: meeting?.committeeId ?? committees[0]?.id ?? '',
    heldOn: meeting?.heldOn ?? '',
    attendees: String(meeting?.attendees ?? ''),
    minutes: meeting?.minutes ?? '',
  })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const attendees = Number(values.attendees || 0)
    if (!values.committeeId || !values.heldOn || !Number.isInteger(attendees) || attendees < 0 || attendees > 500) {
      return setError(copy.form.required)
    }
    setError('')
    setSubmitting(true)
    const body = { heldOn: values.heldOn, attendees, minutes: values.minutes.trim() }
    try {
      if (meeting) await apiRequest(`/governance/meetings/${meeting.id}`, { method: 'PUT', body })
      else await apiRequest('/governance/meetings', { method: 'POST', body: { ...body, committeeId: values.committeeId } })
      toast.success(copy.savedToast)
      await onChanged()
      onClose()
    } catch {
      setError(g.failed)
      setSubmitting(false)
    }
  }

  async function remove() {
    if (!meeting) return
    setSubmitting(true)
    try {
      await apiRequest(`/governance/meetings/${meeting.id}`, { method: 'DELETE' })
      toast.success(copy.deletedToast)
      await onChanged()
      onClose()
    } catch {
      setError(g.failed)
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{meeting ? copy.form.titleEdit : copy.form.titleNew}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="meeting-committee" label={copy.committee}>
              <NativeSelect
                id="meeting-committee"
                value={values.committeeId}
                disabled={meeting !== null}
                onChange={(event) => setValues((v) => ({ ...v, committeeId: event.target.value }))}
              >
                {committees.map((committee) => (
                  <option key={committee.id} value={committee.id}>
                    {committee.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="meeting-date" label={copy.heldOn}>
              <Input id="meeting-date" type="date" value={values.heldOn} onChange={(event) => setValues((v) => ({ ...v, heldOn: event.target.value }))} />
            </FormField>
            <FormField id="meeting-attendees" label={copy.attendees}>
              <Input
                id="meeting-attendees"
                type="number"
                min={0}
                max={500}
                value={values.attendees}
                onChange={(event) => setValues((v) => ({ ...v, attendees: event.target.value }))}
              />
            </FormField>
          </div>
          <PrivacyNotice />
          <FormField id="meeting-minutes" label={copy.text}>
            <Textarea
              id="meeting-minutes"
              rows={8}
              maxLength={MINUTES_MAX}
              value={values.minutes}
              onChange={(event) => setValues((v) => ({ ...v, minutes: event.target.value }))}
            />
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            {meeting ? (
              <Button type="button" variant="ghost" className="text-destructive" disabled={submitting} onClick={() => void remove()}>
                {g.delete}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                {g.cancel}
              </Button>
              <Button type="submit" disabled={submitting}>
                {g.save}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ActionDialog({
  meeting,
  people,
  onClose,
  onChanged,
}: {
  meeting: Meeting
  people: Person[]
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict } = useI18n()
  const g = dict.governance
  const copy = g.minutes
  const [description, setDescription] = useState('')
  const [dueOn, setDueOn] = useState('')
  const [owner, setOwner] = useState<OwnerValue>({ ownerId: '', ownerName: '' })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!description.trim() || !dueOn || !hasOwner(owner)) return setError(copy.form.actionRequired)
    setError('')
    setSubmitting(true)
    try {
      await apiRequest(`/governance/meetings/${meeting.id}/actions`, {
        method: 'POST',
        body: { description: description.trim(), dueOn, ...ownerBody(owner) },
      })
      toast.success(copy.actionSaved)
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
            <DialogTitle>{copy.form.actionTitle}</DialogTitle>
          </DialogHeader>
          <FormField id="action-description" label={copy.actionDescription}>
            <Input id="action-description" maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} />
          </FormField>
          <OwnerField id="action-owner" people={people} value={owner} onChange={setOwner} />
          <FormField id="action-due" label={copy.dueOn}>
            <Input id="action-due" type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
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
