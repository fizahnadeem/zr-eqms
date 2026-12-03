'use client'

import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/lib/i18n/i18n-context'
import type { QuestionType } from '../types'

const QUESTION_TYPES: QuestionType[] = ['rating', 'single', 'text']

export interface DraftQuestion {
  id: string
  type: QuestionType
  promptEn: string
  optionsText: string
  required: boolean
}

interface SurveyQuestionEditorProps {
  question: DraftQuestion
  canRemove: boolean
  onChange: (patch: Partial<DraftQuestion>) => void
  onRemove: () => void
}

export function SurveyQuestionEditor({ question, canRemove, onChange, onRemove }: SurveyQuestionEditorProps) {
  const { dict } = useI18n()
  const copy = dict.surveys.builder

  return (
    <li className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <FormField id={`${question.id}-prompt`} label={copy.questionPrompt}>
          <Input id={`${question.id}-prompt`} value={question.promptEn} onChange={(event) => onChange({ promptEn: event.target.value })} />
        </FormField>
        <FormField id={`${question.id}-type`} label={copy.questionType}>
          <NativeSelect id={`${question.id}-type`} value={question.type} onChange={(event) => onChange({ type: event.target.value as QuestionType })}>
            {QUESTION_TYPES.map((option) => (
              <option key={option} value={option}>
                {dict.surveys.questionType[option]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
      {question.type === 'single' && (
        <FormField id={`${question.id}-options`} label={copy.options}>
          <Textarea id={`${question.id}-options`} rows={3} value={question.optionsText} onChange={(event) => onChange({ optionsText: event.target.value })} />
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
