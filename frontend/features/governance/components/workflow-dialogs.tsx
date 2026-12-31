'use client'

import { Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  MAX_STEPS,
  STEP_ROLES,
  TARGET_TYPES,
  templateProblems,
  workflowProblem,
  type StepRole,
  type TargetType,
  type TemplateInput,
  type WorkflowRun,
  type WorkflowStep,
  type WorkflowTemplate,
} from '@/features/governance/workflows'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Define or edit an approval chain: a record type and one to six steps, each decided by one role. */
export function TemplateDialog({
  template,
  onSave,
  onOpenChange,
}: {
  template: WorkflowTemplate | null
  onSave: (body: TemplateInput, id?: string) => Promise<unknown>
  onOpenChange: (open: boolean) => void
}) {
  const { dict } = useI18n()
  const copy = dict.governance.workflows
  const [name, setName] = useState(template?.name ?? '')
  const [targetType, setTargetType] = useState<TargetType>(template?.targetType ?? 'evidence')
  const [steps, setSteps] = useState<WorkflowStep[]>(template?.steps ?? [{ name: '', role: 'qaDirector' }])
  const [active, setActive] = useState(template?.active ?? true)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const setStep = (index: number, change: Partial<WorkflowStep>) =>
    setSteps((current) => current.map((step, i) => (i === index ? { ...step, ...change } : step)))

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body: TemplateInput = { name: name.trim(), targetType, steps: steps.map((s) => ({ ...s, name: s.name.trim() })), active }
    const problem = templateProblems(body)
    if (problem) return setError(problem === 'name' ? copy.form.needName : copy.form.needSteps)
    setBusy(true)
    try {
      await onSave(body, template?.id)
      toast.success(copy.form.saved)
      onOpenChange(false)
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'template_name_taken' ? copy.form.nameTaken : copy.failed)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{template ? copy.form.editTitle : copy.form.addTitle}</DialogTitle>
            <DialogDescription>{copy.form.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="wf-name" label={copy.form.name}>
              <Input id="wf-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
            </FormField>
            <FormField id="wf-target" label={copy.form.targetType}>
              <NativeSelect id="wf-target" value={targetType} onChange={(event) => setTargetType(event.target.value as TargetType)}>
                {TARGET_TYPES.map((type) => (
                  <option key={type} value={type}>{copy.targets[type]}</option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{copy.form.steps}</legend>
            <ol className="space-y-2">
              {steps.map((step, index) => (
                <li key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_12rem_auto]">
                  <FormField id={`wf-step-${index}`} label={`${index + 1}. ${copy.form.stepName}`}>
                    <Input id={`wf-step-${index}`} value={step.name} maxLength={80} onChange={(event) => setStep(index, { name: event.target.value })} />
                  </FormField>
                  <FormField id={`wf-role-${index}`} label={copy.form.stepRole}>
                    <NativeSelect id={`wf-role-${index}`} value={step.role} onChange={(event) => setStep(index, { role: event.target.value as StepRole })}>
                      {STEP_ROLES.map((role) => (
                        <option key={role} value={role}>{dict.shell.roles[role]}</option>
                      ))}
                    </NativeSelect>
                  </FormField>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={copy.form.removeStep}
                    disabled={steps.length === 1}
                    onClick={() => setSteps((current) => current.filter((_, i) => i !== index))}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ol>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={steps.length >= MAX_STEPS}
              onClick={() => setSteps((current) => [...current, { name: '', role: 'qaDirector' }])}
            >
              <Plus aria-hidden="true" />
              {copy.form.addStep}
            </Button>
          </fieldset>
          {template && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="size-4 accent-primary" />
              {copy.form.active}
            </label>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={busy}>{busy ? copy.form.saving : copy.form.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Start an active template on one record, named by its code (EV-004, R-002 ...), except for "other". */
export function StartDialog({
  templates,
  onStart,
  onStale,
  onOpenChange,
}: {
  templates: WorkflowTemplate[]
  onStart: (body: { templateId: string; targetCode: string; title: string }) => Promise<WorkflowRun>
  /** Reloads templates and runs after a refusal that means the list is out of date. */
  onStale: () => Promise<void>
  onOpenChange: (open: boolean) => void
}) {
  const { dict, format } = useI18n()
  const copy = dict.governance.workflows
  const active = templates.filter((t) => t.active)
  const [templateId, setTemplateId] = useState(active[0]?.id ?? '')
  const [targetCode, setTargetCode] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const template = active.find((t) => t.id === templateId)
  const needsCode = template !== undefined && template.targetType !== 'other'

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!template || !title.trim() || (needsCode && !targetCode.trim())) return setError(copy.start.incomplete)
    setBusy(true)
    try {
      const run = await onStart({ templateId, targetCode: needsCode ? targetCode.trim() : '', title: title.trim() })
      toast.success(format(copy.start.started, { code: run.code }))
      onOpenChange(false)
    } catch (failure) {
      const problem = workflowProblem(failure)
      if (problem === 'outOfScope') {
        toast.error(dict.common.serverErrors.outOfScope)
        onOpenChange(false)
        return void (await onStale())
      }
      setError(problem === 'targetNotFound' ? copy.start.notFound : copy.failed)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{copy.start.title}</DialogTitle>
            <DialogDescription>{copy.start.description}</DialogDescription>
          </DialogHeader>
          <FormField id="run-template" label={copy.start.template}>
            <NativeSelect id="run-template" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
              {active.map((t) => (
                <option key={t.id} value={t.id}>{`${t.name} · ${copy.targets[t.targetType]}`}</option>
              ))}
            </NativeSelect>
          </FormField>
          {needsCode && (
            <FormField id="run-code" label={copy.start.code} hint={copy.start.codeHint}>
              <Input id="run-code" dir="ltr" value={targetCode} maxLength={40} onChange={(event) => setTargetCode(event.target.value)} />
            </FormField>
          )}
          <FormField id="run-title" label={copy.start.what}>
            <Input id="run-title" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
          </FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={busy}>{busy ? copy.start.starting : copy.start.submit}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Approve or return the current step, with an optional note. Returning ends the chain. */
export function DecisionDialog({
  run,
  decision,
  onDecide,
  onStale,
  onOpenChange,
}: {
  run: WorkflowRun
  decision: 'approved' | 'returned'
  onDecide: (id: string, body: { decision: 'approved' | 'returned'; note: string }) => Promise<WorkflowRun>
  onStale: () => Promise<void>
  onOpenChange: (open: boolean) => void
}) {
  const { dict, format } = useI18n()
  const copy = dict.governance.workflows
  const [note, setNote] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const step = run.steps[run.currentStep]

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (decision === 'returned' && !note.trim()) return setError(copy.decide.needNote)
    setBusy(true)
    try {
      await onDecide(run.id, { decision, note: note.trim() })
      toast.success(format(decision === 'approved' ? copy.decide.approvedToast : copy.decide.returnedToast, { code: run.code }))
      onOpenChange(false)
    } catch (failure) {
      const problem = workflowProblem(failure)
      if (problem === 'outOfScope') {
        toast.error(dict.common.serverErrors.outOfScope)
        onOpenChange(false)
        return void (await onStale())
      }
      setError(problem === 'alreadyDecided' ? copy.decide.alreadyDecided : problem === 'finished' ? copy.decide.finished : copy.failed)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{format(decision === 'approved' ? copy.decide.approveTitle : copy.decide.returnTitle, { code: run.code })}</DialogTitle>
            <DialogDescription>{format(copy.decide.description, { step: step?.name ?? '', title: run.title })}</DialogDescription>
          </DialogHeader>
          <FormField id="run-note" label={decision === 'returned' ? copy.decide.reason : copy.decide.note}>
            <Textarea id="run-note" rows={3} value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} />
          </FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" variant={decision === 'returned' ? 'destructive' : 'default'} disabled={busy}>
              {decision === 'approved' ? copy.decide.approve : copy.decide.return}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
