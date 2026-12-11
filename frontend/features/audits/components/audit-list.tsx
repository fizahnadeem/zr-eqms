'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { AuditInput, AuditKind, AuditStatus, FindingDetail, QualityAudit } from '@/features/audits/types'
import { AUDIT_STATUS_TONE, nextAuditStatus } from '@/features/audits/utils'
import { usePrograms } from '@/features/outcomes/use-programs'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { RaiseFindingDialog } from './raise-finding-dialog'

interface AuditListProps {
  audits: QualityAudit[]
  canEdit: boolean
  onPlan: (input: AuditInput) => Promise<void>
  onStatus: (id: string, status: AuditStatus) => Promise<void>
  onRaised: (finding: FindingDetail) => void
}

const EMPTY: AuditInput = { title: '', scope: '', kind: 'internal', plannedOn: '', leadName: '', programId: null }

export function AuditList({ audits, canEdit, onPlan, onStatus, onRaised }: AuditListProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.audits.auditList
  const [input, setInput] = useState<AuditInput>(EMPTY)
  const [error, setError] = useState<string | undefined>()
  const [raisingFor, setRaisingFor] = useState<QualityAudit | null>(null)
  const programs = usePrograms(canEdit)

  async function plan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!input.title.trim() || !input.plannedOn || !input.leadName.trim()) return setError(copy.incomplete)
    try {
      await onPlan({ ...input, title: input.title.trim(), scope: input.scope.trim(), leadName: input.leadName.trim() })
      toast.success(copy.planned)
      setInput(EMPTY)
      setError(undefined)
    } catch {
      setError(copy.failed)
    }
  }

  async function advance(audit: QualityAudit, status: AuditStatus) {
    try {
      await onStatus(audit.id, status)
      toast.success(format(copy.statusChanged, { status: dict.audits.auditStatus[status] }))
    } catch {
      toast.error(copy.failed)
    }
  }

  return (
    <div className="space-y-6">
      {audits.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <ul className="space-y-3">
          {audits.map((audit) => {
            const next = nextAuditStatus(audit.status)
            return (
              <li key={audit.id} className="space-y-2 rounded-lg border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{audit.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {format(copy.line, { kind: dict.audits.auditKind[audit.kind], date: formatDate(audit.plannedOn, locale), lead: audit.leadName })}
                    </p>
                  </div>
                  <StatusBadge tone={AUDIT_STATUS_TONE[audit.status]}>{dict.audits.auditStatus[audit.status]}</StatusBadge>
                </div>
                {audit.scope && <p className="text-sm leading-relaxed">{audit.scope}</p>}
                <p className="text-xs text-muted-foreground">{format(copy.findings, { total: audit.findings, open: audit.openFindings })}</p>
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setRaisingFor(audit)}>{copy.raiseFinding}</Button>
                    {next && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => void advance(audit, next)}>
                        {copy.moveTo[next]}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {canEdit && (
        <form onSubmit={plan} noValidate className="space-y-3 rounded-lg border border-dashed border-border p-4">
          <p className="text-sm font-medium">{copy.planTitle}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="audit-title" label={copy.title} className="sm:col-span-2">
              <Input id="audit-title" value={input.title} maxLength={200} onChange={(event) => setInput({ ...input, title: event.target.value })} />
            </FormField>
            <FormField id="audit-scope" label={copy.scope} className="sm:col-span-2">
              <Input id="audit-scope" value={input.scope} maxLength={1000} onChange={(event) => setInput({ ...input, scope: event.target.value })} />
            </FormField>
            <FormField id="audit-kind" label={copy.kind}>
              <NativeSelect id="audit-kind" value={input.kind} onChange={(event) => setInput({ ...input, kind: event.target.value as AuditKind })}>
                <option value="internal">{dict.audits.auditKind.internal}</option>
                <option value="external">{dict.audits.auditKind.external}</option>
              </NativeSelect>
            </FormField>
            <FormField id="audit-date" label={copy.date}>
              <Input id="audit-date" type="date" value={input.plannedOn} onChange={(event) => setInput({ ...input, plannedOn: event.target.value })} />
            </FormField>
            <FormField id="audit-lead" label={copy.lead}>
              <Input id="audit-lead" value={input.leadName} maxLength={200} onChange={(event) => setInput({ ...input, leadName: event.target.value })} />
            </FormField>
            {programs.length > 0 && (
              <FormField id="audit-program" label={copy.program} hint={copy.programHint} className="sm:col-span-2">
                <NativeSelect
                  id="audit-program"
                  value={input.programId ?? ''}
                  onChange={(event) => setInput({ ...input, programId: event.target.value || null })}
                >
                  <option value="">{copy.wholeUniversity}</option>
                  {programs.map((program) => (
                    <option key={program.id} value={program.id}>
                      {program.code} · {program.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            )}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit">{copy.plan}</Button>
        </form>
      )}
      {raisingFor && (
        <RaiseFindingDialog source="audit" sourceId={raisingFor.id} sourceLabel={raisingFor.title} onOpenChange={(open) => !open && setRaisingFor(null)} onRaised={onRaised} />
      )}
    </div>
  )
}
