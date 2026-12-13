'use client'

import { Check, Clock, Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { CurriculumInput, CurriculumVersion } from '@/features/academics/types'
import { curriculumStatusTone } from '@/features/academics/utils'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useScope } from '@/lib/hooks/use-scope'
import { useI18n } from '@/lib/i18n/i18n-context'

/** The version moved on in another tab or for another person (submitted, approved, returned): the action no longer applies. */
function changedElsewhere(failure: unknown): boolean {
  return failure instanceof ApiError && (failure.code === 'curriculum_not_draft' || failure.code === 'curriculum_not_submitted')
}

interface PanelProps {
  programId: string
  versions: CurriculumVersion[]
  onChanged: () => Promise<void>
}

/** ACD-1: curriculum versions of the programme, each with its approval steps (done in order). */
export function CurriculumPanel({ programId, versions, onChanged }: PanelProps) {
  const { dict } = useI18n()
  const copy = dict.academics.curriculum
  const permissions = usePermissions()
  // Phase 11: curriculum is programme-level; Faculty and people outside the programme's scope only read it.
  const inScope = useScope().changesProgram(programId)
  const canEdit = permissions.canEdit && inScope
  const [editing, setEditing] = useState<CurriculumVersion | 'new' | null>(null)
  const [returning, setReturning] = useState<CurriculumVersion | null>(null)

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
      {versions.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <ul className="space-y-4">
          {versions.map((version) => (
            <li key={version.id}>
              <VersionCard version={version} inScope={inScope} onEdit={() => setEditing(version)} onReturn={() => setReturning(version)} onChanged={onChanged} />
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <CurriculumDialog
          programId={programId}
          version={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onChanged={onChanged}
        />
      )}
      {returning && <ReturnDialog version={returning} onClose={() => setReturning(null)} onChanged={onChanged} />}
    </div>
  )
}

function VersionCard({
  version,
  inScope,
  onEdit,
  onReturn,
  onChanged,
}: {
  version: CurriculumVersion
  inScope: boolean
  onEdit: () => void
  onReturn: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format, locale } = useI18n()
  const copy = dict.academics.curriculum
  const permissions = usePermissions()
  const canEdit = permissions.canEdit && inScope
  const canApprove = permissions.canApprove && inScope
  const [busy, setBusy] = useState(false)
  const next = version.steps.find((step) => !step.done)

  async function act(path: 'submit' | 'approve-step') {
    setBusy(true)
    try {
      const saved = await apiRequest<CurriculumVersion>(`/curriculum/${version.id}/${path}`, { method: 'POST', body: {} })
      if (path === 'submit') toast.success(format(copy.submitted, { version: version.version }))
      else if (saved.status === 'approved') toast.success(format(copy.approved, { version: version.version }))
      else toast.success(format(copy.stepApproved, { step: next?.name ?? '' }))
      await onChanged()
    } catch (failure) {
      if (changedElsewhere(failure)) {
        toast.error(format(copy.changedElsewhere, { version: version.version }))
        await onChanged()
      } else toast.error(dict.academics.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article aria-labelledby={`curriculum-${version.id}`} className="space-y-4 rounded-lg border border-border bg-card p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id={`curriculum-${version.id}`} className="flex flex-wrap items-center gap-2 font-semibold">
            <span>
              {copy.version} {version.version}
            </span>
            <StatusBadge tone={curriculumStatusTone(version.status)}>{copy.status[version.status]}</StatusBadge>
            {version.current && <StatusBadge tone="brand">{copy.current}</StatusBadge>}
          </h2>
          <p className="text-sm text-muted-foreground">
            {format(copy.effectiveFrom, { date: formatDate(version.effectiveFrom, locale) })} ·{' '}
            {format(copy.createdBy, { name: version.createdBy })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && version.status === 'draft' && (
            <>
              <Button size="sm" variant="outline" onClick={onEdit} disabled={busy}>
                {dict.academics.edit}
              </Button>
              <Button size="sm" onClick={() => void act('submit')} disabled={busy}>
                {copy.submit}
              </Button>
            </>
          )}
          {canApprove && version.status === 'submitted' && next && (
            <>
              <Button size="sm" onClick={() => void act('approve-step')} disabled={busy}>
                {format(copy.approveStep, { step: next.name })}
              </Button>
              <Button size="sm" variant="outline" onClick={onReturn} disabled={busy}>
                {copy.return}
              </Button>
            </>
          )}
        </div>
      </header>
      {version.returnNote && version.status === 'draft' && (
        <p role="note" className="rounded-md border border-warning bg-warning-subtle px-3 py-2 text-sm">
          {format(copy.returned, { note: version.returnNote })}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="space-y-1">
          <h3 className="text-sm font-medium">{copy.changes}</h3>
          <p className="text-sm whitespace-pre-line text-muted-foreground">{version.changes || copy.noChanges}</p>
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-medium">{copy.steps}</h3>
          <ol className="space-y-2">
            {version.steps.map((step, index) => (
              <li key={step.name} className="flex gap-2 text-sm">
                {step.done ? (
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                ) : (
                  <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                )}
                <span>
                  <span className="font-medium">
                    {index + 1}. {step.name}
                  </span>{' '}
                  <span className="text-muted-foreground">
                    {step.done && step.doneAt
                      ? format(copy.stepDone, { name: step.doneBy ?? '', date: formatDate(step.doneAt.slice(0, 10), locale) })
                      : copy.stepPending}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </article>
  )
}

function CurriculumDialog({
  programId,
  version,
  onClose,
  onChanged,
}: {
  programId: string
  version: CurriculumVersion | null
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format } = useI18n()
  const copy = dict.academics.curriculum
  const form = copy.form
  const [values, setValues] = useState({
    version: version?.version ?? '',
    effectiveFrom: version?.effectiveFrom ?? '',
    changes: version?.changes ?? '',
  })
  const [steps, setSteps] = useState<string[]>(version ? version.steps.map((step) => step.name) : [...form.defaultSteps])
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const names = steps.map((step) => step.trim()).filter(Boolean)
    if (!values.version.trim() || !values.effectiveFrom || names.length === 0) return setError(form.required)
    if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) return setError(form.duplicateSteps)
    const body: CurriculumInput = { ...values, version: values.version.trim(), changes: values.changes.trim(), steps: names }
    setError('')
    setSubmitting(true)
    try {
      if (version) await apiRequest(`/curriculum/${version.id}`, { method: 'PUT', body })
      else await apiRequest(`/programs/${programId}/curriculum`, { method: 'POST', body })
      toast.success(format(form.saved, { version: body.version }))
      await onChanged()
      onClose()
    } catch (failure) {
      if (version && changedElsewhere(failure)) {
        toast.error(format(copy.changedElsewhere, { version: version.version }))
        await onChanged()
        onClose()
        return
      }
      setError(failure instanceof ApiError && failure.code === 'curriculum_version_exists' ? form.exists : dict.academics.failed)
    } finally {
      setSubmitting(false)
    }
  }

  async function remove() {
    if (!version) return
    setSubmitting(true)
    try {
      await apiRequest(`/curriculum/${version.id}`, { method: 'DELETE' })
      toast.success(format(copy.deleted, { version: version.version }))
      await onChanged()
      onClose()
    } catch (failure) {
      if (changedElsewhere(failure)) {
        toast.error(format(copy.changedElsewhere, { version: version.version }))
        await onChanged()
        onClose()
        return
      }
      setError(dict.academics.failed)
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{version ? format(form.titleEdit, { version: version.version }) : form.titleNew}</DialogTitle>
            <DialogDescription>{form.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="curriculum-version" label={form.version} hint={form.versionHint}>
              <Input
                id="curriculum-version"
                maxLength={40}
                value={values.version}
                onChange={(event) => setValues((current) => ({ ...current, version: event.target.value }))}
              />
            </FormField>
            <FormField id="curriculum-effective" label={form.effectiveFrom}>
              <Input
                id="curriculum-effective"
                type="date"
                value={values.effectiveFrom}
                onChange={(event) => setValues((current) => ({ ...current, effectiveFrom: event.target.value }))}
              />
            </FormField>
          </div>
          <FormField id="curriculum-changes" label={form.changes}>
            <Textarea
              id="curriculum-changes"
              rows={3}
              maxLength={4000}
              value={values.changes}
              onChange={(event) => setValues((current) => ({ ...current, changes: event.target.value }))}
            />
          </FormField>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{form.steps}</legend>
            {steps.map((step, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  aria-label={format(form.step, { number: index + 1 })}
                  maxLength={100}
                  value={step}
                  onChange={(event) =>
                    setSteps((current) => current.map((value, i) => (i === index ? event.target.value : value)))
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={format(form.removeStep, { number: index + 1 })}
                  disabled={steps.length === 1}
                  onClick={() => setSteps((current) => current.filter((_, i) => i !== index))}
                >
                  <X aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ))}
            {steps.length < 6 && (
              <Button type="button" variant="outline" size="sm" onClick={() => setSteps((current) => [...current, ''])}>
                <Plus aria-hidden="true" className="size-4" />
                {form.addStep}
              </Button>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            {version ? (
              <Button type="button" variant="ghost" className="text-destructive" disabled={submitting} onClick={() => void remove()}>
                {dict.academics.delete}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                {dict.academics.cancel}
              </Button>
              <Button type="submit" disabled={submitting}>
                {dict.academics.save}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ReturnDialog({
  version,
  onClose,
  onChanged,
}: {
  version: CurriculumVersion
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format } = useI18n()
  const copy = dict.academics.curriculum
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!note.trim()) return
    setSubmitting(true)
    try {
      await apiRequest(`/curriculum/${version.id}/return`, { method: 'POST', body: { note: note.trim() } })
      toast.success(format(copy.returnedToast, { version: version.version }))
      await onChanged()
      onClose()
    } catch (failure) {
      if (changedElsewhere(failure)) {
        toast.error(format(copy.changedElsewhere, { version: version.version }))
        await onChanged()
        onClose()
        return
      }
      toast.error(dict.academics.failed)
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{format(copy.returnForm.title, { version: version.version })}</DialogTitle>
          </DialogHeader>
          <FormField id="curriculum-return-note" label={copy.returnForm.note}>
            <Textarea id="curriculum-return-note" rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {dict.academics.cancel}
            </Button>
            <Button type="submit" disabled={submitting || !note.trim()}>
              {copy.returnForm.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
