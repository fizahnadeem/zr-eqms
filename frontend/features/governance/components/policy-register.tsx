'use client'

import { Plus } from 'lucide-react'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { OwnerField, hasOwner, ownerBody, type OwnerValue } from '@/features/governance/components/owner-field'
import type { Person, Policy, PolicyVersion, VersionInput } from '@/features/governance/types'
import { SUMMARY_MAX, canPublishPolicy, policyStateTone, reviewCounts, validEvidenceCode, versionStatusTone } from '@/features/governance/utils'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { POLICY_REVIEW_WINDOW_DAYS } from '@/lib/constants'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

type Editing =
  | { kind: 'new' }
  | { kind: 'details'; policy: Policy }
  | { kind: 'version'; policy: Policy }
  | { kind: 'draft'; policy: Policy; version: PolicyVersion }

/** GOV-1: the policy register. One draft and one version in force at a time; review states come from the API. */
export function PolicyRegister({ policies, people, onChanged }: { policies: Policy[]; people: Person[]; onChanged: () => Promise<void> }) {
  const { dict, format } = useI18n()
  const copy = dict.governance.policies
  const { canEdit } = usePermissions()
  const [editing, setEditing] = useState<Editing | null>(null)
  const counts = reviewCounts(policies)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl space-y-1">
          <p className="text-sm text-muted-foreground">{copy.description}</p>
          {policies.length > 0 && (
            <p className="text-sm font-medium tabular-nums">{format(copy.summaryLine, { reviewDue: counts.reviewDue, overdue: counts.overdue })}</p>
          )}
        </div>
        {canEdit && (
          <Button size="sm" onClick={() => setEditing({ kind: 'new' })}>
            <Plus aria-hidden="true" className="size-4" />
            {copy.add}
          </Button>
        )}
      </div>
      {policies.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <ul className="space-y-4">
          {policies.map((policy) => (
            <li key={policy.id}>
              <PolicyCard policy={policy} onEdit={setEditing} onChanged={onChanged} />
            </li>
          ))}
        </ul>
      )}
      {editing?.kind === 'new' && <PolicyDialog policy={null} people={people} onClose={() => setEditing(null)} onChanged={onChanged} />}
      {editing?.kind === 'details' && <PolicyDialog policy={editing.policy} people={people} onClose={() => setEditing(null)} onChanged={onChanged} />}
      {(editing?.kind === 'version' || editing?.kind === 'draft') && (
        <VersionDialog
          policy={editing.policy}
          version={editing.kind === 'draft' ? editing.version : null}
          onClose={() => setEditing(null)}
          onChanged={onChanged}
        />
      )}
    </div>
  )
}

function PolicyCard({ policy, onEdit, onChanged }: { policy: Policy; onEdit: (editing: Editing) => void; onChanged: () => Promise<void> }) {
  const { dict, format, locale } = useI18n()
  const g = dict.governance
  const copy = g.policies
  const { canEdit, canApprove } = usePermissions()
  const [busy, setBusy] = useState(false)
  const base = `/governance/policies/${policy.id}`

  async function run(work: () => Promise<unknown>, success: string) {
    setBusy(true)
    try {
      await work()
      toast.success(success)
      await onChanged()
    } catch (failure) {
      toast.error(failure instanceof ApiError && failure.code === 'policy_not_approved' ? copy.publishNeedsApproval : g.failed)
    } finally {
      setBusy(false)
    }
  }

  const current = policy.current
  return (
    <article aria-labelledby={`policy-${policy.id}`} className="space-y-3 rounded-lg border border-border bg-card p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id={`policy-${policy.id}`} className="font-semibold text-balance">
            <span className="tabular-nums">{policy.code}</span> {policy.title}
          </h2>
          <p className="text-sm text-muted-foreground">
            {g.owner}: {policy.ownerName}
            {policy.category ? ` · ${policy.category}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge tone={policyStateTone(policy.reviewState)}>{copy.state[policy.reviewState]}</StatusBadge>
          <StatusBadge tone={policy.published ? 'brand' : 'neutral'}>{policy.published ? g.published : g.notPublished}</StatusBadge>
        </div>
      </header>
      <div className="grid gap-3 text-sm md:grid-cols-2">
        <div className="space-y-1">
          <p className="font-medium">{current ? format(copy.inForce, { version: current.version }) : copy.noneInForce}</p>
          {current && (
            <>
              <p className="text-muted-foreground">{current.summary}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {copy.reviewDue}: {formatDate(current.reviewDue, locale)}
                {current.approvedBy && current.approvedAt
                  ? ` · ${format(copy.approvedBy, { name: current.approvedBy })}, ${formatDate(current.approvedAt.slice(0, 10), locale)}`
                  : ''}
              </p>
              <EvidenceLink code={current.evidenceCode} />
            </>
          )}
        </div>
        {policy.draft && (
          <div className="space-y-1 rounded-md border border-dashed border-border p-3">
            <p className="font-medium">{format(copy.draftLine, { version: policy.draft.version })}</p>
            <p className="text-muted-foreground">{policy.draft.summary}</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {copy.reviewDue}: {formatDate(policy.draft.reviewDue, locale)}
            </p>
            <EvidenceLink code={policy.draft.evidenceCode} />
          </div>
        )}
      </div>
      {policy.versions.length > 1 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">{copy.history}</summary>
          <ul className="mt-2 space-y-1">
            {policy.versions.map((version) => (
              <li key={version.id} className="flex flex-wrap items-center gap-2">
                <span className="tabular-nums">{version.version}</span>
                <StatusBadge tone={versionStatusTone(version.status)}>{copy.versionStatus[version.status]}</StatusBadge>
                {version.approvedAt && <span className="text-xs text-muted-foreground">{formatDate(version.approvedAt.slice(0, 10), locale)}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {(canEdit || canApprove) && (
        <footer className="flex flex-wrap gap-2 border-t border-border pt-3">
          {canEdit && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit({ kind: 'details', policy })}>
              {g.edit}
            </Button>
          )}
          {canEdit &&
            (policy.draft ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit({ kind: 'draft', policy, version: policy.draft! })}>
                {copy.editDraft}
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit({ kind: 'version', policy })}>
                {copy.newVersion}
              </Button>
            ))}
          {canApprove && policy.draft && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(
                  () => apiRequest(`/governance/policy-versions/${policy.draft!.id}/approve`, { method: 'POST', body: {} }),
                  format(copy.approvedToast, { version: policy.draft!.version }),
                )
              }
            >
              {format(copy.approveDraft, { version: policy.draft.version })}
            </Button>
          )}
          {canApprove &&
            (policy.published ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => apiRequest(`${base}/unpublish`, { method: 'POST', body: {} }), format(copy.unpublishedToast, { code: policy.code }))}>
                {g.unpublish}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !canPublishPolicy(policy)}
                title={canPublishPolicy(policy) ? undefined : copy.publishNeedsApproval}
                onClick={() => void run(() => apiRequest(`${base}/publish`, { method: 'POST', body: {} }), format(copy.publishedToast, { code: policy.code }))}
              >
                {g.publish}
              </Button>
            ))}
          {canEdit && !current && policy.versions.every((version) => version.status === 'draft') && (
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              disabled={busy}
              onClick={() => void run(() => apiRequest(base, { method: 'DELETE' }), format(copy.deletedToast, { code: policy.code }))}
            >
              {g.delete}
            </Button>
          )}
        </footer>
      )}
    </article>
  )
}

function EvidenceLink({ code }: { code: string | null }) {
  const { dict } = useI18n()
  const copy = dict.governance.policies
  if (!code) return <p className="text-xs text-muted-foreground">{copy.noEvidence}</p>
  return (
    <p className="text-xs">
      {copy.evidence}:{' '}
      <Link href={`/evidence?id=${encodeURIComponent(code)}`} className="font-medium text-brand underline-offset-4 hover:underline">
        {code}
      </Link>
    </p>
  )
}

function VersionFields({ id, values, onChange }: { id: string; values: VersionInput; onChange: (values: VersionInput) => void }) {
  const { dict, format } = useI18n()
  const form = dict.governance.policies.form
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={`${id}-version`} label={form.version}>
          <Input id={`${id}-version`} maxLength={20} value={values.version} onChange={(event) => onChange({ ...values, version: event.target.value })} />
        </FormField>
        <FormField id={`${id}-review`} label={form.reviewDue} hint={format(form.reviewHint, { days: POLICY_REVIEW_WINDOW_DAYS })}>
          <Input id={`${id}-review`} type="date" value={values.reviewDue} onChange={(event) => onChange({ ...values, reviewDue: event.target.value })} />
        </FormField>
      </div>
      <FormField id={`${id}-summary`} label={form.summary} hint={form.summaryHint}>
        <Textarea id={`${id}-summary`} rows={3} maxLength={SUMMARY_MAX} value={values.summary} onChange={(event) => onChange({ ...values, summary: event.target.value })} />
      </FormField>
      <FormField id={`${id}-evidence`} label={form.evidenceCode} hint={form.evidenceHint}>
        <Input
          id={`${id}-evidence`}
          maxLength={10}
          placeholder="EV-012"
          value={values.evidenceCode ?? ''}
          onChange={(event) => onChange({ ...values, evidenceCode: event.target.value })}
        />
      </FormField>
    </>
  )
}

function versionError(values: VersionInput, form: { required: string; badCode: string }): string | null {
  if (!values.version.trim() || !values.reviewDue) return form.required
  if (!validEvidenceCode(values.evidenceCode ?? '')) return form.badCode
  return null
}

function versionBody(values: VersionInput): VersionInput {
  const code = (values.evidenceCode ?? '').trim().toUpperCase()
  return { version: values.version.trim(), summary: values.summary.trim(), reviewDue: values.reviewDue, evidenceCode: code || null }
}

function apiMessage(failure: unknown, form: Record<string, string>, fallback: string): string {
  if (!(failure instanceof ApiError)) return fallback
  const known: Record<string, string> = {
    evidence_not_found: form.evidenceMissing,
    version_exists: form.versionExists,
    draft_exists: form.draftExists,
  }
  return known[failure.code] ?? fallback
}

function PolicyDialog({ policy, people, onClose, onChanged }: { policy: Policy | null; people: Person[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const { dict, format } = useI18n()
  const g = dict.governance
  const form = g.policies.form
  const [title, setTitle] = useState(policy?.title ?? '')
  const [category, setCategory] = useState(policy?.category ?? '')
  const [owner, setOwner] = useState<OwnerValue>({ ownerId: policy?.ownerId ?? '', ownerName: policy?.ownerId ? '' : (policy?.ownerName ?? '') })
  const [version, setVersion] = useState<VersionInput>({ version: '1.0', summary: '', evidenceCode: '', reviewDue: '' })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim() || !hasOwner(owner)) return setError(form.required)
    const problem = policy ? null : versionError(version, form)
    if (problem) return setError(problem)
    setError('')
    setSubmitting(true)
    const fields = { title: title.trim(), category: category.trim(), ...ownerBody(owner) }
    try {
      const saved = policy
        ? await apiRequest<Policy>(`/governance/policies/${policy.id}`, { method: 'PUT', body: fields })
        : await apiRequest<Policy>('/governance/policies', { method: 'POST', body: { ...fields, firstVersion: versionBody(version) } })
      toast.success(format(g.policies.savedToast, { code: saved.code }))
      await onChanged()
      onClose()
    } catch (failure) {
      setError(apiMessage(failure, form, g.failed))
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{policy ? format(form.titleEdit, { code: policy.code }) : form.titleNew}</DialogTitle>
          </DialogHeader>
          <FormField id="policy-title" label={form.title}>
            <Input id="policy-title" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
          </FormField>
          <FormField id="policy-category" label={form.category}>
            <Input id="policy-category" maxLength={100} value={category} onChange={(event) => setCategory(event.target.value)} />
          </FormField>
          <OwnerField id="policy-owner" people={people} value={owner} onChange={setOwner} />
          {!policy && <VersionFields id="policy-first" values={version} onChange={setVersion} />}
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

function VersionDialog({
  policy,
  version,
  onClose,
  onChanged,
}: {
  policy: Policy
  version: PolicyVersion | null
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format } = useI18n()
  const g = dict.governance
  const form = g.policies.form
  const [values, setValues] = useState<VersionInput>({
    version: version?.version ?? '',
    summary: version?.summary ?? policy.current?.summary ?? '',
    evidenceCode: version?.evidenceCode ?? policy.current?.evidenceCode ?? '',
    reviewDue: version?.reviewDue ?? '',
  })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const problem = versionError(values, form)
    if (problem) return setError(problem)
    setError('')
    setSubmitting(true)
    try {
      if (version) await apiRequest(`/governance/policy-versions/${version.id}`, { method: 'PUT', body: versionBody(values) })
      else await apiRequest(`/governance/policies/${policy.id}/versions`, { method: 'POST', body: versionBody(values) })
      toast.success(format(g.policies.savedToast, { code: policy.code }))
      await onChanged()
      onClose()
    } catch (failure) {
      setError(apiMessage(failure, form, g.failed))
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{format(version ? form.titleDraft : form.titleVersion, { code: policy.code })}</DialogTitle>
          </DialogHeader>
          <VersionFields id="policy-version" values={values} onChange={setValues} />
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
