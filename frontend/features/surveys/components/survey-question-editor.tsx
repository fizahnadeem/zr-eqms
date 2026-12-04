'use client'

import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/lib/i18n/i18n-context'
import type { DraftQuestion } from '../draft'
import type { QuestionType } from '../types'

const QUESTION_TYPES: QuestionType[] = ['rating', 'single', 'text']
const LANGUAGES = [
  { key: 'en', dir: 'ltr' },
  { key: 'ar', dir: 'rtl' },
  { key: 'ur', dir: 'rtl' },
] as const

interface SurveyQuestionEditorProps {
  question: DraftQuestion
  number: number
  invalid: boolean
  canRemove: boolean
  onChange: (patch: Partial<DraftQuestion>) => void
  onRemove: () => void
}

export function SurveyQuestionEditor({ question, number, invalid, canRemove, onChange, onRemove }: SurveyQuestionEditorProps) {
  const { dict, format } = useI18n()
  const copy = dict.surveys.builder
  const id = `question-${question.id}`

  return (
    <li className="space-y-3 rounded-lg border border-border bg-card p-4" aria-label={format(copy.questionNumber, { number })}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm font-semibold">{format(copy.questionNumber, { number })}</p>
        <FormField id={`${id}-type`} label={copy.questionType} className="w-full sm:w-48">
          <NativeSelect id={`${id}-type`} value={question.type} onChange={(event) => onChange({ type: event.target.value as QuestionType })}>
            {QUESTION_TYPES.map((option) => (
              <option key={option} value={option}>
                {dict.surveys.questionType[option]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {LANGUAGES.map(({ key, dir }) => (
          <FormField key={key} id={`${id}-${key}`} label={copy.prompt[key]} error={key === 'en' && invalid && !question.prompt.en.trim() ? copy.promptRequired : undefined}>
            <Input
              id={`${id}-${key}`}
              dir={dir}
              lang={key}
              value={question.prompt[key]}
              onChange={(event) => onChange({ prompt: { ...question.prompt, [key]: event.target.value } })}
            />
          </FormField>
        ))}
      </div>
      {question.type === 'single' && (
        <FormField id={`${id}-options`} label={copy.options} hint={copy.optionsHint} error={invalid && question.prompt.en.trim() ? copy.optionsRequired : undefined}>
          <Textarea id={`${id}-options`} rows={3} value={question.optionsText} onChange={(event) => onChange({ optionsText: event.target.value })} />
        </FormField>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={question.required} onChange={(event) => onChange({ required: event.target.checked })} className="size-4 accent-brand" />
          {copy.required}
        </label>
        <Button type="button" variant="ghost" size="sm" disabled={!canRemove} onClick={onRemove}>
          {copy.removeQuestion}
        </Button>
      </div>
    </li>
  )
}
