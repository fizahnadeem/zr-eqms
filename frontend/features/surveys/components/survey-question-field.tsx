'use client'

import type { ResponseCopy } from '@/features/surveys/response-copy'
import { pickLocalized } from '../localize'
import type { SurveyAnswerValue, SurveyLocale, SurveyQuestion } from '../types'

const RATING_VALUES = [1, 2, 3, 4, 5]

interface SurveyQuestionFieldProps {
  question: SurveyQuestion
  locale: SurveyLocale
  copy: ResponseCopy
  value: SurveyAnswerValue | undefined
  missing: boolean
  onChange: (value: SurveyAnswerValue) => void
}

export function SurveyQuestionField({ question, locale, copy, value, missing, onChange }: SurveyQuestionFieldProps) {
  const prompt = pickLocalized(question.prompt, locale)

  return (
    <fieldset className="space-y-3" aria-describedby={missing ? `${question.id}-error` : undefined}>
      <legend className="text-base leading-relaxed font-medium">
        {prompt}
        {!question.required && <span className="ms-2 text-xs font-normal text-muted-foreground">({copy.optional})</span>}
      </legend>

      {question.type === 'rating' && (
        <div className="space-y-2">
          <div className="grid grid-cols-5 gap-2">
            {RATING_VALUES.map((rating) => (
              <label key={rating} className="relative">
                <input type="radio" name={question.id} value={rating} checked={value === rating} onChange={() => onChange(rating)} className="peer sr-only" />
                <span className="flex min-h-11 items-center justify-center rounded-md border border-border bg-card text-base font-medium peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                  {rating}
                </span>
              </label>
            ))}
          </div>
          <p className="flex justify-between gap-2 text-xs text-muted-foreground">
            <span>{copy.scaleLow}</span>
            <span>{copy.scaleHigh}</span>
          </p>
        </div>
      )}

      {question.type === 'single' && (
        <div className="space-y-2">
          {question.options.map((option) => (
            <label
              key={option.value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border bg-card px-3 has-checked:border-primary has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input type="radio" name={question.id} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="size-4 accent-primary" />
              <span className="text-base">{pickLocalized(option.label, locale)}</span>
            </label>
          ))}
        </div>
      )}

      {question.type === 'text' && (
        <textarea
          aria-label={prompt}
          rows={4}
          maxLength={2000}
          placeholder={copy.textPlaceholder}
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-28 w-full rounded-md border border-input bg-background px-3 py-2 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      )}

      {missing && (
        <p id={`${question.id}-error`} role="alert" className="text-sm text-destructive">
          {copy.required}
        </p>
      )}
    </fieldset>
  )
}
