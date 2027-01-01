'use client'

import { Check, CornerUpLeft } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { RUN_STATUS_TONE, targetHref, type WorkflowRun, type WorkflowTemplate } from '@/features/governance/workflows'
import { useWorkflows } from '@/features/governance/use-workflows'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { DecisionDialog, TemplateDialog } from './workflow-dialogs'
import { StartDialog } from './workflow-start-dialog'

type Filter = 'waiting' | 'running' | 'finished'

/**
 * Configurable workflows (GOV-1, phase 11): approval chains defined by the Administer right, started on a record by
 * the Edit right and decided step by step by the named role, never by the person who started the chain.
 */
export function WorkflowsPanel() {
  const { dict, format } = useI18n()
  const copy = dict.governance.workflows
  const { canEdit, canAdminister } = usePermissions()
  const data = useWorkflows()
  const [editing, setEditing] = useState<WorkflowTemplate | 'new' | null>(null)
  const [starting, setStarting] = useState(false)
  const [deciding, setDeciding] = useState<{ run: WorkflowRun; decision: 'approved' | 'returned' } | null>(null)
  const [filter, setFilter] = useState<Filter>('waiting')

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'loading') return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  const waiting = data.runs.filter((run) => run.canDecide)
  const shown = data.runs.filter((run) =>
    filter === 'waiting' ? run.canDecide : filter === 'running' ? run.status === 'running' : run.status !== 'running',
  )
  const hasActive = data.templates.some((t) => t.active)

  async function cancel(run: WorkflowRun) {
    try {
      await data.cancel(run.id)
      toast.success(format(copy.cancelled, { code: run.code }))
    } catch {
      toast.error(copy.failed)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
        {canEdit && hasActive && <Button type="button" onClick={() => setStarting(true)}>{copy.startButton}</Button>}
      </div>

      <section aria-labelledby="wf-runs" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="wf-runs" className="font-medium">{copy.runsTitle}</h2>
          <div role="group" aria-label={copy.filterLabel} className="flex flex-wrap gap-1">
            {(['waiting', 'running', 'finished'] as const).map((value) => (
              <Button key={value} type="button" size="sm" variant={filter === value ? 'secondary' : 'ghost'} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {value === 'waiting' ? format(copy.filters.waiting, { count: waiting.length }) : copy.filters[value]}
              </Button>
            ))}
          </div>
        </div>
        {shown.length === 0 ? (
          <EmptyState title={filter === 'waiting' ? copy.noneWaiting : copy.noRuns} description={data.templates.length === 0 ? copy.noTemplatesHint : undefined} />
        ) : (
          <ul className="space-y-3">
            {shown.map((run) => (
              <RunCard key={run.id} run={run} onDecide={(decision) => setDeciding({ run, decision })} onCancel={() => void cancel(run)} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="wf-templates" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="wf-templates" className="font-medium">{copy.templatesTitle}</h2>
          {canAdminister && <Button type="button" size="sm" variant="outline" onClick={() => setEditing('new')}>{copy.addTemplate}</Button>}
        </div>
        {data.templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noTemplates}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.templates.map((template) => (
              <li key={template.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium" dir="auto">{template.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {copy.targets[template.targetType]} · {template.steps.map((s) => `${s.name} (${dict.shell.roles[s.role]})`).join(' → ')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {!template.active && <StatusBadge tone="neutral">{copy.inactive}</StatusBadge>}
                  <span className="text-xs text-muted-foreground">{format(copy.runCount, { count: template.runs })}</span>
                  {canAdminister && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(template)}>{copy.edit}</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editing && <TemplateDialog template={editing === 'new' ? null : editing} onSave={data.saveTemplate} onOpenChange={(open) => !open && setEditing(null)} />}
      {starting && <StartDialog templates={data.templates} onStart={data.start} onStale={data.reload} onOpenChange={setStarting} />}
      {deciding && (
        <DecisionDialog run={deciding.run} decision={deciding.decision} onDecide={data.decide} onStale={data.reload} onOpenChange={(open) => !open && setDeciding(null)} />
      )}
    </div>
  )
}

function RunCard({ run, onDecide, onCancel }: { run: WorkflowRun; onDecide: (d: 'approved' | 'returned') => void; onCancel: () => void }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.governance.workflows
  const href = targetHref(run.targetType, run.targetCode)

  return (
    <li className="space-y-3 rounded-lg border border-border p-4" data-testid="workflow-run">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">
            <bdi dir="ltr" className="tabular-nums">{run.code}</bdi> · <span dir="auto">{run.title}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {run.templateName} · {copy.targets[run.targetType]}
            {run.targetCode && (
              <>
                {' · '}
                {href ? (
                  <Link href={href} className="font-medium text-brand underline-offset-4 hover:underline"><bdi dir="ltr">{run.targetCode}</bdi></Link>
                ) : (
                  <bdi dir="ltr">{run.targetCode}</bdi>
                )}
              </>
            )}
            {' · '}
            {format(copy.startedBy, { name: run.startedBy, date: formatDate(run.startedAt.slice(0, 10), locale) })}
          </p>
        </div>
        <StatusBadge tone={RUN_STATUS_TONE[run.status]}>{copy.status[run.status]}</StatusBadge>
      </div>
      <ol className="flex flex-wrap gap-2" aria-label={copy.stepsLabel}>
        {run.steps.map((step) => {
          const current = run.status === 'running' && step.position === run.currentStep
          const state = step.decision ?? (current ? 'current' : 'pending')
          return (
            <li
              key={step.position}
              aria-current={current ? 'step' : undefined}
              className={`rounded-md border px-2.5 py-1.5 text-xs ${current ? 'border-brand bg-brand-subtle/50' : 'border-border'}`}
            >
              <span className="font-medium">{step.position + 1}. {step.name}</span>
              <span className="text-muted-foreground"> · {dict.shell.roles[step.role]} · {copy.stepState[state]}</span>
              {step.decidedBy && <span className="block text-muted-foreground">{step.decidedBy}{step.note && `: ${step.note}`}</span>}
            </li>
          )
        })}
      </ol>
      {(run.canDecide || run.canCancel) && (
        <div className="flex flex-wrap gap-2">
          {run.canDecide && (
            <>
              <Button type="button" size="sm" onClick={() => onDecide('approved')}>
                <Check aria-hidden="true" />
                {copy.decide.approve}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => onDecide('returned')}>
                <CornerUpLeft aria-hidden="true" className="rtl:-scale-x-100" />
                {copy.decide.return}
              </Button>
            </>
          )}
          {run.canCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>{copy.cancel}</Button>}
        </div>
      )}
    </li>
  )
}
