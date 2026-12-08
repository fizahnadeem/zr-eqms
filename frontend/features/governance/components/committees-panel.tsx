'use client'

import { Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { Committee, CommitteeInput, MemberRole, Person } from '@/features/governance/types'
import { committeeStatusTone } from '@/features/governance/utils'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

const CADENCES = ['monthly', 'quarterly', 'annual'] as const
const ROLES: MemberRole[] = ['chair', 'secretary', 'member', 'observer']

interface PanelProps {
  committees: Committee[]
  people: Person[]
  onChanged: () => Promise<void>
}

/** GOV-1: standing committees and their members. Publishing puts a committee on the public page. */
export function CommitteesPanel({ committees, people, onChanged }: PanelProps) {
  const { dict } = useI18n()
  const copy = dict.governance.committees
  const { canEdit } = usePermissions()
  const [editing, setEditing] = useState<Committee | 'new' | null>(null)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{copy.description}</p>
        {canEdit && (
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" className="size-4" />
            {copy.add}
          </Button>
        )}
      </div>
      {committees.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {committees.map((committee) => (
            <li key={committee.id}>
              <CommitteeCard committee={committee} people={people} onEdit={() => setEditing(committee)} onChanged={onChanged} />
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <CommitteeDialog committee={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onChanged={onChanged} />
      )}
    </div>
  )
}

function CommitteeCard({
  committee,
  people,
  onEdit,
  onChanged,
}: {
  committee: Committee
  people: Person[]
  onEdit: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format, locale } = useI18n()
  const g = dict.governance
  const copy = g.committees
  const { canEdit, canApprove } = usePermissions()
  const [busy, setBusy] = useState(false)

  async function run(work: () => Promise<unknown>, success: string) {
    setBusy(true)
    try {
      await work()
      toast.success(success)
      await onChanged()
    } catch (failure) {
      toast.error(failure instanceof ApiError && failure.status === 409 ? copy.hasMeetings : g.failed)
    } finally {
      setBusy(false)
    }
  }

  const base = `/governance/committees/${committee.id}`
  return (
    <article aria-labelledby={`committee-${committee.id}`} className="flex h-full flex-col gap-4 rounded-lg border border-border bg-card p-5">
      <header className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 id={`committee-${committee.id}`} className="font-semibold text-balance">
            {committee.name}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            <StatusBadge tone={committeeStatusTone(committee.status)}>{copy.status[committee.status]}</StatusBadge>
            <StatusBadge tone={committee.published ? 'brand' : 'neutral'}>{committee.published ? g.published : g.notPublished}</StatusBadge>
          </div>
        </div>
        {committee.purpose && <p className="text-sm text-muted-foreground">{committee.purpose}</p>}
      </header>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">{copy.chairTitle}</dt>
          <dd>{committee.chairTitle || '—'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.cadence}</dt>
          <dd>{copy.cadenceLabels[committee.cadence]}</dd>
        </div>
        <div className="col-span-2 text-muted-foreground">
          {committee.lastMeeting
            ? format(copy.meetings, { count: committee.meetings, date: formatDate(committee.lastMeeting, locale) })
            : copy.noMeetings}
        </div>
      </dl>
      <section aria-labelledby={`members-${committee.id}`} className="space-y-2">
        <h3 id={`members-${committee.id}`} className="text-sm font-medium">
          {copy.members}
        </h3>
        {committee.members.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noMembers}</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {committee.members.map((member) => (
              <li key={member.id} className="flex items-center justify-between gap-2 py-1.5">
                <span className="min-w-0">
                  <span className="font-medium">{member.name}</span>{' '}
                  <span className="text-muted-foreground">· {copy.roles[member.memberRole]}</span>
                  {!member.hasAccount && <span className="text-xs text-muted-foreground"> · {g.noAccount}</span>}
                </span>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={format(copy.removeMember, { name: member.name })}
                    disabled={busy}
                    onClick={() => void run(() => apiRequest(`${base}/members/${member.id}`, { method: 'DELETE' }), format(copy.saved, { name: committee.name }))}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && <AddMember committee={committee} people={people} onChanged={onChanged} />}
      </section>
      {committee.published && committee.publishedBy && (
        <p className="text-xs text-muted-foreground">{format(copy.publishedBy, { name: committee.publishedBy })}</p>
      )}
      {(canEdit || canApprove) && (
        <footer className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3">
          {canEdit && (
            <Button size="sm" variant="outline" onClick={onEdit} disabled={busy}>
              {g.edit}
            </Button>
          )}
          {canApprove &&
            (committee.published ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void run(() => apiRequest(`${base}/unpublish`, { method: 'POST', body: {} }), format(copy.unpublishedToast, { name: committee.name }))}
              >
                {g.unpublish}
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void run(() => apiRequest(`${base}/publish`, { method: 'POST', body: {} }), format(copy.publishedToast, { name: committee.name }))}
              >
                {g.publish}
              </Button>
            ))}
          {canApprove && (
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              disabled={busy}
              onClick={() => void run(() => apiRequest(base, { method: 'DELETE' }), format(copy.deleted, { name: committee.name }))}
            >
              {g.delete}
            </Button>
          )}
        </footer>
      )}
    </article>
  )
}

function AddMember({ committee, people, onChanged }: { committee: Committee; people: Person[]; onChanged: () => Promise<void> }) {
  const { dict, format } = useI18n()
  const g = dict.governance
  const copy = g.committees
  const [open, setOpen] = useState(false)
  const [userId, setUserId] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<MemberRole>('member')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!userId && !name.trim()) return
    setBusy(true)
    try {
      await apiRequest(`/governance/committees/${committee.id}/members`, {
        method: 'POST',
        body: { userId: userId || null, name: name.trim(), memberRole: role },
      })
      toast.success(format(copy.saved, { name: committee.name }))
      setUserId('')
      setName('')
      setOpen(false)
      await onChanged()
    } catch {
      toast.error(g.failed)
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" className="size-4" />
        {copy.addMember}
      </Button>
    )
  }
  const id = `member-${committee.id}`
  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 rounded-md border border-border p-3" aria-label={copy.addMember}>
      <p className="text-xs text-muted-foreground">{copy.memberHint}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-account`} label={copy.memberAccount}>
          <NativeSelect id={`${id}-account`} value={userId} onChange={(event) => setUserId(event.target.value)}>
            <option value="">{g.ownerNone}</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {!userId && (
          <FormField id={`${id}-name`} label={copy.memberName}>
            <Input id={`${id}-name`} maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
          </FormField>
        )}
        <FormField id={`${id}-role`} label={copy.memberRole}>
          <NativeSelect id={`${id}-role`} value={role} onChange={(event) => setRole(event.target.value as MemberRole)}>
            {ROLES.map((value) => (
              <option key={value} value={value}>
                {copy.roles[value]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || (!userId && !name.trim())}>
          {copy.addMember}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
          {g.cancel}
        </Button>
      </div>
    </form>
  )
}

function CommitteeDialog({
  committee,
  onClose,
  onChanged,
}: {
  committee: Committee | null
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format } = useI18n()
  const g = dict.governance
  const copy = g.committees
  const form = copy.form
  const [values, setValues] = useState<CommitteeInput>({
    name: committee?.name ?? '',
    purpose: committee?.purpose ?? '',
    cadence: committee?.cadence ?? 'quarterly',
    status: committee?.status ?? 'active',
    chairTitle: committee?.chairTitle ?? '',
  })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!values.name.trim()) return setError(form.required)
    setError('')
    setSubmitting(true)
    const body = { ...values, name: values.name.trim(), purpose: values.purpose.trim(), chairTitle: values.chairTitle.trim() }
    try {
      if (committee) await apiRequest(`/governance/committees/${committee.id}`, { method: 'PUT', body })
      else await apiRequest('/governance/committees', { method: 'POST', body })
      toast.success(format(copy.saved, { name: body.name }))
      await onChanged()
      onClose()
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'committee_exists' ? form.exists : g.failed)
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{committee ? format(form.titleEdit, { name: committee.name }) : form.titleNew}</DialogTitle>
          </DialogHeader>
          <FormField id="committee-name" label={form.name}>
            <Input id="committee-name" maxLength={200} value={values.name} onChange={(event) => setValues((v) => ({ ...v, name: event.target.value }))} />
          </FormField>
          <FormField id="committee-purpose" label={form.purpose}>
            <Textarea id="committee-purpose" rows={2} maxLength={1000} value={values.purpose} onChange={(event) => setValues((v) => ({ ...v, purpose: event.target.value }))} />
          </FormField>
          <FormField id="committee-chair" label={form.chairTitle} hint={form.chairTitleHint}>
            <Input id="committee-chair" maxLength={100} value={values.chairTitle} onChange={(event) => setValues((v) => ({ ...v, chairTitle: event.target.value }))} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="committee-cadence" label={form.cadence}>
              <NativeSelect
                id="committee-cadence"
                value={values.cadence}
                onChange={(event) => setValues((v) => ({ ...v, cadence: event.target.value as CommitteeInput['cadence'] }))}
              >
                {CADENCES.map((value) => (
                  <option key={value} value={value}>
                    {copy.cadenceLabels[value]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="committee-status" label={form.status}>
              <NativeSelect
                id="committee-status"
                value={values.status}
                onChange={(event) => setValues((v) => ({ ...v, status: event.target.value as CommitteeInput['status'] }))}
              >
                <option value="active">{copy.status.active}</option>
                <option value="dormant">{copy.status.dormant}</option>
              </NativeSelect>
            </FormField>
          </div>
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
