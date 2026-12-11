'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { LEVEL_TONE, STATUS_TONE, type Risk } from '@/features/audits/risks'
import type { FindingSummary } from '@/features/audits/types'
import { useRisks } from '@/features/audits/use-risks'
import { FINDING_STATUS_TONE } from '@/features/audits/utils'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { RiskFormDialog } from './risk-form-dialog'
import { RiskHeatmap, type Cell } from './risk-heatmap'

/** The university's risk register (RSK-1, phase 11): heatmap, list, owners and the findings each risk is linked to. */
export function RiskRegister({ findings, canEdit, onOpenFinding }: { findings: FindingSummary[]; canEdit: boolean; onOpenFinding: (id: string) => void }) {
  const { dict, format } = useI18n()
  const copy = dict.audits.risks
  const data = useRisks()
  const [cell, setCell] = useState<Cell | null>(null)
  const [editing, setEditing] = useState<Risk | 'new' | null>(null)

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'loading') return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  const shown = cell
    ? data.risks.filter((risk) => risk.status !== 'closed' && risk.likelihood === cell.likelihood && risk.impact === cell.impact)
    : data.risks

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl space-y-1">
          <h2 className="font-medium">{copy.title}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
        </div>
        {canEdit && <Button type="button" onClick={() => setEditing('new')}>{copy.add}</Button>}
      </div>

      {data.risks.length === 0 ? (
        <EmptyState title={copy.empty} description={canEdit ? copy.emptyHint : undefined} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <RiskHeatmap risks={data.risks} selected={cell} onSelect={setCell} />
          <section aria-labelledby="risk-list-title" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="risk-list-title" className="text-sm font-medium">
                {cell ? format(copy.filtered, { likelihood: cell.likelihood, impact: cell.impact }) : copy.list}
              </h3>
              {cell && <Button type="button" variant="ghost" size="sm" onClick={() => setCell(null)}>{copy.showAll}</Button>}
            </div>
            {shown.length === 0 ? (
              <p className="text-sm text-muted-foreground">{copy.noneInCell}</p>
            ) : (
              <ul className="space-y-3">
                {shown.map((risk) => (
                  <RiskCard
                    key={risk.id}
                    risk={risk}
                    findings={findings}
                    canEdit={canEdit}
                    onEdit={() => setEditing(risk)}
                    onOpenFinding={onOpenFinding}
                    onLink={data.link}
                    onUnlink={data.unlink}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {editing && (
        <RiskFormDialog
          risk={editing === 'new' ? null : editing}
          onAdd={data.add}
          onUpdate={data.update}
          onOpenChange={(open) => !open && setEditing(null)}
        />
      )}
    </div>
  )
}

function RiskCard({
  risk,
  findings,
  canEdit,
  onEdit,
  onOpenFinding,
  onLink,
  onUnlink,
}: {
  risk: Risk
  findings: FindingSummary[]
  canEdit: boolean
  onEdit: () => void
  onOpenFinding: (id: string) => void
  onLink: (id: string, findingId: string) => Promise<Risk>
  onUnlink: (id: string, findingId: string) => Promise<Risk>
}) {
  const { dict, format, locale } = useI18n()
  const copy = dict.audits.risks
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const linkable = findings.filter((finding) => !risk.findings.some((linked) => linked.id === finding.id))
  const closed = risk.status === 'closed'

  async function run(action: () => Promise<Risk>, message: string) {
    setBusy(true)
    try {
      await action()
      toast.success(message)
      setChoice('')
    } catch {
      toast.error(copy.form.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className={`space-y-3 rounded-lg border border-border bg-card p-4 ${closed ? 'opacity-75' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs text-muted-foreground"><span className="font-mono">{risk.code}</span> · {copy.category[risk.category]}</p>
          <p className="font-medium">{risk.title}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone={LEVEL_TONE[risk.level]}>{copy.level[risk.level]} · {format(copy.score, { score: risk.score })}</StatusBadge>
          <StatusBadge tone={STATUS_TONE[risk.status]}>{copy.status[risk.status]}</StatusBadge>
          {risk.reviewDue && <StatusBadge tone="warning">{copy.reviewDue}</StatusBadge>}
        </div>
      </div>
      {risk.description && <p className="text-sm leading-relaxed">{risk.description}</p>}
      <p className="text-xs text-muted-foreground">
        {format(copy.owner, { name: risk.ownerName })}
        {' · '}
        {copy.likelihood} {risk.likelihood} × {copy.impact} {risk.impact}
        {risk.reviewOn && <> · {format(copy.reviewOn, { date: formatDate(risk.reviewOn, locale) })}</>}
      </p>
      {risk.mitigation && (
        <div className="space-y-0.5">
          <p className="text-xs font-medium text-muted-foreground">{copy.mitigation}</p>
          <p className="text-sm leading-relaxed whitespace-pre-line">{risk.mitigation}</p>
        </div>
      )}
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">{copy.findings}</p>
        {risk.findings.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noFindings}</p>
        ) : (
          <ul className="space-y-1">
            {risk.findings.map((finding) => (
              <li key={finding.id} className="flex flex-wrap items-center gap-2 text-sm">
                <button type="button" className="min-w-0 text-start underline-offset-4 hover:underline" onClick={() => onOpenFinding(finding.id)}>
                  <span className="font-mono text-xs">{finding.code}</span> {finding.statement}
                </button>
                <StatusBadge tone={FINDING_STATUS_TONE[finding.status]}>{dict.audits.findingStatus[finding.status]}</StatusBadge>
                {canEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => void run(() => onUnlink(risk.id, finding.id), format(copy.unlinked, { code: finding.code }))}
                  >
                    {format(copy.unlink, { code: finding.code })}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          {linkable.length > 0 && (
            <>
              <NativeSelect
                aria-label={copy.linkFinding}
                className="w-auto max-w-full sm:max-w-xs"
                value={choice}
                onChange={(event) => setChoice(event.target.value)}
              >
                <option value="">{copy.chooseFinding}</option>
                {linkable.map((finding) => (
                  <option key={finding.id} value={finding.id}>
                    {finding.code} · {finding.statement.slice(0, 80)}
                  </option>
                ))}
              </NativeSelect>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!choice || busy}
                onClick={() => {
                  const code = linkable.find((finding) => finding.id === choice)?.code ?? ''
                  void run(() => onLink(risk.id, choice), format(copy.linked, { code }))
                }}
              >
                {copy.link}
              </Button>
            </>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={onEdit} aria-label={format(copy.edit, { code: risk.code })}>
            {dict.common.edit}
          </Button>
        </div>
      )}
    </li>
  )
}
