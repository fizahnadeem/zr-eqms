'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useCourseChoices } from '@/features/governance/use-course-choices'
import { offeringsFor, workflowProblem, type RunStart, type WorkflowRun, type WorkflowTemplate } from '@/features/governance/workflows'
import { useScope } from '@/lib/hooks/use-scope'
import { useI18n } from '@/lib/i18n/i18n-context'

/**
 * Start an active template on one record, named by its code (EV-004, R-002 ...), except for "other". A course
 * code names one course per term: when it names several offerings the starter may change, an offering picker
 * appears and its id goes with the request (courseId). The API asks for it too (422 course_offering_required).
 */
export function StartDialog({
  templates,
  onStart,
  onStale,
  onOpenChange,
}: {
  templates: WorkflowTemplate[]
  onStart: (body: RunStart) => Promise<WorkflowRun>
  /** Reloads templates and runs after a refusal that means the list is out of date. */
  onStale: () => Promise<void>
  onOpenChange: (open: boolean) => void
}) {
  const { dict, format } = useI18n()
  const copy = dict.governance.workflows
  const { changesCourse } = useScope()
  const active = templates.filter((t) => t.active)
  const [templateId, setTemplateId] = useState(active[0]?.id ?? '')
  const [targetCode, setTargetCode] = useState('')
  const [title, setTitle] = useState('')
  const [courseId, setCourseId] = useState('')
  // Set when the API answered course_offering_required: every offering of the code is then offered.
  const [askedFor, setAskedFor] = useState('')
  const [error, setError] = useState<string>()
  const [titleError, setTitleError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const template = active.find((t) => t.id === templateId)
  const needsCode = template !== undefined && template.targetType !== 'other'
  const courseChain = template?.targetType === 'course'
  const choices = useCourseChoices(courseChain)
  const code = targetCode.trim()
  const asked = askedFor !== '' && askedFor === code.toUpperCase()
  const offerings = courseChain ? offeringsFor(choices.offerings, code, changesCourse, asked) : []
  const picking = offerings.length > 1 || (asked && offerings.length > 0)
  const chosen = picking && offerings.some((offering) => offering.id === courseId) ? courseId : ''

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(undefined)
    setTitleError(undefined)
    // An empty "What is being approved" (or only spaces) is refused next to that field; a missing chain or code, at
    // the form.
    if (!template || (needsCode && !code)) return setError(copy.start.incomplete)
    if (!title.trim()) return setTitleError(copy.start.needTitle)
    if (picking && !chosen) return setError(copy.start.offeringRequired)
    setBusy(true)
    try {
      const body: RunStart = { templateId, targetCode: needsCode ? code : '', title: title.trim(), ...(chosen ? { courseId: chosen } : {}) }
      const run = await onStart(body)
      toast.success(format(copy.start.started, { code: run.code }))
      onOpenChange(false)
    } catch (failure) {
      const problem = workflowProblem(failure)
      if (problem === 'outOfScope') {
        toast.error(dict.common.serverErrors.outOfScope)
        onOpenChange(false)
        return void (await onStale())
      }
      if (problem === 'offeringRequired') setAskedFor(code.toUpperCase())
      if (problem === 'needTitle') {
        setTitleError(copy.start.needTitle)
        return setBusy(false)
      }
      setError(problem === 'targetNotFound' ? copy.start.notFound : problem === 'offeringRequired' ? copy.start.offeringRequired : copy.failed)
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
          {courseChain && choices.state === 'loading' && code && (
            <p aria-busy="true" className="text-sm text-muted-foreground">{copy.start.offeringsLoading}</p>
          )}
          {picking && (
            <FormField id="run-offering" label={copy.start.offering} hint={copy.start.offeringHint}>
              <NativeSelect id="run-offering" value={chosen} onChange={(event) => setCourseId(event.target.value)}>
                <option value="">{copy.start.chooseOffering}</option>
                {offerings.map((offering) => (
                  <option key={offering.id} value={offering.id}>{`${offering.term} · ${offering.program}`}</option>
                ))}
              </NativeSelect>
            </FormField>
          )}
          <FormField id="run-title" label={copy.start.what} error={titleError}>
            <Input
              id="run-title"
              value={title}
              maxLength={200}
              aria-invalid={titleError ? true : undefined}
              aria-describedby={titleError ? 'run-title-error' : undefined}
              onChange={(event) => setTitle(event.target.value)}
            />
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
