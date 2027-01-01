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
  refusedSteps,
  templateFieldProblem,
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
  const [fieldError, setFieldError] = useState<'name' | 'steps' | null>(null)
  // Steps marked with "Every step needs a name": the blank ones, or those a 422 named.
  const [badSteps, setBadSteps] = useState<number[]>([])
  const [busy, setBusy] = useState(false)

  const setStep = (index: number, change: Partial<WorkflowStep>) =>
    setSteps((current) => current.map((step, i) => (i === index ? { ...step, ...change } : step)))

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body: TemplateInput = { name: name.trim(), targetType, steps: steps.map((s) => ({ ...s, name: s.name.trim() })), active }
    setError(undefined)
    const problem = templateProblems(body)
    // A blank name or step name is refused next to its field; too many or no steps is a form-level message.
    if (problem === 'name' || (problem === 'steps' && body.steps.length > 0 && body.steps.length <= MAX_STEPS)) {
      setBadSteps(body.steps.flatMap((s, i) => (s.name ? [] : [i])))
      return setFieldError(problem)
    }
    if (problem) return setError(copy.form.needSteps)
    setFieldError(null)
    setBusy(true)
    try {
      await onSave(body, template?.id)
      toast.success(copy.form.saved)
      onOpenChange(false)
    } catch (failure) {
      const field = templateFieldProblem(failure)
      if (field === 'steps') setBadSteps(refusedSteps(failure, body.steps.length))
      if (field) setFieldError(field)
      else setError(failure instanceof ApiError && failure.code === 'template_name_taken' ? copy.form.nameTaken : copy.failed)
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
            <FormField id="wf-name" label={copy.form.name} error={fieldError === 'name' ? copy.form.needName : undefined}>
              <Input
                id="wf-name"
                value={name}
                maxLength={120}
                aria-invalid={fieldError === 'name' || undefined}
                aria-describedby={fieldError === 'name' ? 'wf-name-error' : undefined}
                onChange={(event) => setName(event.target.value)}
              />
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
                  <FormField
                    id={`wf-step-${index}`}
                    label={`${index + 1}. ${copy.form.stepName}`}
                    error={fieldError === 'steps' && badSteps.includes(index) ? copy.form.needSteps : undefined}
                  >
                    <Input
                      id={`wf-step-${index}`}
                      value={step.name}
                      maxLength={80}
                      aria-invalid={(fieldError === 'steps' && badSteps.includes(index)) || undefined}
                      aria-describedby={fieldError === 'steps' && badSteps.includes(index) ? `wf-step-${index}-error` : undefined}
                      onChange={(event) => setStep(index, { name: event.target.value })}
                    />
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

/** Approve the current step with an optional note, or return it with a required reason. Returning ends the chain. */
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
  const [noteError, setNoteError] = useState<string>()
  const step = run.steps[run.currentStep]
  // A Return needs a reason that is more than spaces; the API refuses a blank one (422 on `note`) as well.
  const needsReason = decision === 'returned' && !note.trim()

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (needsReason) return setNoteError(copy.decide.needReason)
    setNoteError(undefined)
    setError(undefined)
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
      if (problem === 'needReason') setNoteError(copy.decide.needReason)
      else setError(problem === 'alreadyDecided' ? copy.decide.alreadyDecided : problem === 'finished' ? copy.decide.finished : copy.failed)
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
          <FormField id="run-note" label={decision === 'returned' ? copy.decide.reason : copy.decide.note} error={noteError}>
            <Textarea
              id="run-note"
              rows={3}
              value={note}
              maxLength={1000}
              required={decision === 'returned'}
              aria-invalid={noteError ? true : undefined}
              aria-describedby={noteError ? 'run-note-error' : undefined}
              onChange={(event) => setNote(event.target.value)}
            />
          </FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" variant={decision === 'returned' ? 'destructive' : 'default'} disabled={busy || needsReason}>
              {decision === 'approved' ? copy.decide.approve : copy.decide.return}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
