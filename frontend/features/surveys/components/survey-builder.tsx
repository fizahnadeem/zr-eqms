'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import type { Survey, SurveyAudience } from '../types'
import { SurveyPreview } from './survey-preview'
import { SurveyQuestionEditor, type DraftQuestion } from './survey-question-editor'

const AUDIENCES: SurveyAudience[] = ['students', 'alumni', 'employers', 'faculty']

function toDraftQuestions(survey: Survey): DraftQuestion[] {
  return survey.questions.map((question) => ({
    id: question.id,
    type: question.type,
    promptEn: question.prompt.en,
    optionsText: question.options.map((option) => option.label.en).join('\n'),
    required: question.required,
  }))
}

export function SurveyBuilder({ survey }: { survey: Survey }) {
  const { dict } = useI18n()
  const copy = dict.surveys.builder
  const { canEdit } = usePermissions()
  const [title, setTitle] = useState(survey.title.en)
  const [audience, setAudience] = useState<SurveyAudience>(survey.audience)
  const [closesOn, setClosesOn] = useState(survey.closesOn)
  const [questions, setQuestions] = useState<DraftQuestion[]>(() => toDraftQuestions(survey))

  function updateQuestion(id: string, patch: Partial<DraftQuestion>) {
    setQuestions((current) => current.map((question) => (question.id === id ? { ...question, ...patch } : question)))
  }

  function addQuestion() {
    setQuestions((current) => [...current, { id: `q-new-${current.length + 1}`, type: 'text', promptEn: '', optionsText: '', required: false }])
  }

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    toast.success(copy.saved)
  }

  return (
    <form onSubmit={handleSave} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
        {!canEdit && <ReadOnlyNotice />}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id={`survey-title-${survey.id}`} label={copy.surveyTitle} className="sm:col-span-2">
            <Input id={`survey-title-${survey.id}`} value={title} onChange={(event) => setTitle(event.target.value)} />
          </FormField>
          <FormField id={`survey-audience-${survey.id}`} label={copy.audience}>
            <NativeSelect id={`survey-audience-${survey.id}`} value={audience} onChange={(event) => setAudience(event.target.value as SurveyAudience)}>
              {AUDIENCES.map((option) => (
                <option key={option} value={option}>
                  {dict.surveys.audience[option]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id={`survey-close-${survey.id}`} label={copy.closeDate}>
            <Input id={`survey-close-${survey.id}`} type="date" value={closesOn} onChange={(event) => setClosesOn(event.target.value)} />
          </FormField>
        </div>

        <ol className="space-y-4">
          {questions.map((question) => (
            <SurveyQuestionEditor
              key={question.id}
              question={question}
              canRemove={questions.length > 1}
              onChange={(patch) => updateQuestion(question.id, patch)}
              onRemove={() => setQuestions((current) => current.filter((item) => item.id !== question.id))}
            />
          ))}
        </ol>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={addQuestion}>
              {copy.addQuestion}
            </Button>
            <Button type="submit">{copy.save}</Button>
          </div>
        )}
      </fieldset>
      <SurveyPreview surveyId={survey.id} questions={questions} />
    </form>
  )
}
