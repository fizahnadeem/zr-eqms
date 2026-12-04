'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/lib/i18n/i18n-context'
import { draftProblems, emptyDraft, nextQuestionId, newQuestion, toDraft, toInput, type DraftQuestion, type SurveyDraft } from '../draft'
import type { Survey, SurveyAudience, SurveyInput } from '../types'
import { SurveyPreview } from './survey-preview'
import { SurveyQuestionEditor } from './survey-question-editor'

const AUDIENCES: SurveyAudience[] = ['students', 'alumni', 'employers', 'faculty']
const TITLE_LANGUAGES = [
  { key: 'en', dir: 'ltr' },
  { key: 'ar', dir: 'rtl' },
  { key: 'ur', dir: 'rtl' },
] as const

interface SurveyBuilderProps {
  /** Null to build a new survey. Only a draft can be edited. */
  survey: Survey | null
  onSave: (input: SurveyInput) => Promise<void>
  onCancel?: () => void
}

export function SurveyBuilder({ survey, onSave, onCancel }: SurveyBuilderProps) {
  const { dict } = useI18n()
  const copy = dict.surveys.builder
  const [draft, setDraft] = useState<SurveyDraft>(() => (survey ? toDraft(survey) : emptyDraft()))
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const problems = draftProblems(draft)
  const formId = survey?.id ?? 'new'

  function patchQuestion(id: string, patch: Partial<DraftQuestion>) {
    setDraft((current) => ({ ...current, questions: current.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) }))
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setChecked(true)
    if (problems.title || problems.questions.length > 0) return void toast.error(copy.fixProblems)
    setBusy(true)
    try {
      await onSave(toInput(draft))
      toast.success(copy.saved)
    } catch {
      toast.error(copy.saveFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSave} noValidate className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="grid gap-4 md:grid-cols-3">
          {TITLE_LANGUAGES.map(({ key, dir }) => (
            <FormField key={key} id={`survey-${formId}-title-${key}`} label={copy.surveyTitle[key]} error={key === 'en' && checked && problems.title ? copy.titleRequired : undefined}>
              <Input
                id={`survey-${formId}-title-${key}`}
                dir={dir}
                lang={key}
                value={draft.title[key]}
                onChange={(event) => setDraft((current) => ({ ...current, title: { ...current.title, [key]: event.target.value } }))}
              />
            </FormField>
          ))}
          <FormField id={`survey-${formId}-audience`} label={copy.audience}>
            <NativeSelect id={`survey-${formId}-audience`} value={draft.audience} onChange={(event) => setDraft((current) => ({ ...current, audience: event.target.value as SurveyAudience }))}>
              {AUDIENCES.map((option) => (
                <option key={option} value={option}>
                  {dict.surveys.audience[option]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id={`survey-${formId}-close`} label={copy.closeDate} hint={copy.closeDateHint}>
            <Input id={`survey-${formId}-close`} type="date" value={draft.closesOn} onChange={(event) => setDraft((current) => ({ ...current, closesOn: event.target.value }))} />
          </FormField>
        </div>

        <ol className="space-y-4">
          {draft.questions.map((question, index) => (
            <SurveyQuestionEditor
              key={question.id}
              question={question}
              number={index + 1}
              invalid={checked && problems.questions.includes(question.id)}
              canRemove={draft.questions.length > 1}
              onChange={(patch) => patchQuestion(question.id, patch)}
              onRemove={() => setDraft((current) => ({ ...current, questions: current.questions.filter((q) => q.id !== question.id) }))}
            />
          ))}
        </ol>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => setDraft((current) => ({ ...current, questions: [...current.questions, { ...newQuestion(0), id: nextQuestionId(current.questions) }] }))}
          >
            {copy.addQuestion}
          </Button>
          <Button type="submit">{busy ? copy.saving : survey ? copy.save : copy.create}</Button>
          {onCancel && (
            <Button type="button" variant="ghost" onClick={onCancel}>
              {copy.cancel}
            </Button>
          )}
        </div>
      </fieldset>
      <SurveyPreview formId={formId} questions={draft.questions} />
    </form>
  )
}
