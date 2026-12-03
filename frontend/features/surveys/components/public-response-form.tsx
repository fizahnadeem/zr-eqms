'use client'

import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { RESPONSE_COPY, RESPONSE_LOCALES } from '@/features/surveys/response-copy'
import { cn } from '@/lib/utils'
import { pickLocalized } from '../localize'
import type { Survey, SurveyAnswerValue, SurveyLocale } from '../types'
import { SurveyQuestionField } from './survey-question-field'

type SubmitState = 'idle' | 'submitting' | 'done' | 'invalid' | 'failed'

function isEmptyAnswer(value: SurveyAnswerValue | undefined): boolean {
  return value === undefined || value === ''
}

interface PublicResponseFormProps {
  survey: Survey
}

export function PublicResponseForm({ survey }: PublicResponseFormProps) {
  const [locale, setLocale] = useState<SurveyLocale>('en')
  const [answers, setAnswers] = useState<Record<string, SurveyAnswerValue>>({})
  const [missingIds, setMissingIds] = useState<string[]>([])
  const [submitState, setSubmitState] = useState<SubmitState>('idle')

  const copy = RESPONSE_COPY[locale]
  const dir = RESPONSE_LOCALES.find((option) => option.value === locale)?.dir ?? 'ltr'
  const isOpen = survey.status === 'open'

  function setAnswer(questionId: string, value: SurveyAnswerValue) {
    setAnswers((current) => ({ ...current, [questionId]: value }))
    setMissingIds((current) => current.filter((id) => id !== questionId))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const missing = survey.questions
      .filter((question) => question.required && isEmptyAnswer(answers[question.id]))
      .map((question) => question.id)

    if (missing.length > 0) {
      setMissingIds(missing)
      setSubmitState('invalid')
      return
    }

    setSubmitState('submitting')
    try {
      const response = await fetch(`/api/surveys/${survey.token}/responses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      })
      if (response.status === 201) {
        setSubmitState('done')
        return
      }
      setSubmitState(response.status === 422 ? 'invalid' : 'failed')
    } catch {
      setSubmitState('failed')
    }
  }

  return (
    <main lang={locale} dir={dir} className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex max-w-md flex-col gap-8 px-4 py-8">
        <div role="group" aria-label={copy.language} className="flex gap-2">
          {RESPONSE_LOCALES.map((option) => {
            const isActive = option.value === locale
            return (
              <button
                key={option.value}
                type="button"
                lang={option.value}
                aria-pressed={isActive}
                onClick={() => setLocale(option.value)}
                className={cn(
                  'min-h-11 flex-1 rounded-md border border-border px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  isActive ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
                )}
              >
                {option.label}
              </button>
            )
          })}
        </div>

        <header className="space-y-2">
          <h1 className="text-2xl font-semibold text-balance">{pickLocalized(survey.title, locale)}</h1>
        </header>

        {!isOpen && (
          <section role="status" className="space-y-2 rounded-lg border border-border bg-card p-5">
            <h2 className="text-lg font-semibold">{copy.closed}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{copy.closedBody}</p>
          </section>
        )}

        {isOpen && submitState === 'done' && (
          <section role="status" className="space-y-2 rounded-lg border border-border bg-card p-5">
            <h2 className="text-lg font-semibold">{copy.thanks}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{copy.thanksBody}</p>
          </section>
        )}

        {isOpen && submitState !== 'done' && (
          <form onSubmit={handleSubmit} noValidate className="space-y-8">
            {survey.questions.map((question) => (
              <SurveyQuestionField
                key={question.id}
                question={question}
                locale={locale}
                copy={copy}
                value={answers[question.id]}
                missing={missingIds.includes(question.id)}
                onChange={(value) => setAnswer(question.id, value)}
              />
            ))}

            {submitState === 'invalid' && (
              <p role="alert" className="text-sm text-destructive">
                {copy.invalid}
              </p>
            )}
            {submitState === 'failed' && (
              <p role="alert" className="text-sm text-destructive">
                {copy.failed}
              </p>
            )}

            <Button type="submit" size="lg" className="min-h-11 w-full" disabled={submitState === 'submitting'}>
              {submitState === 'submitting' ? copy.submitting : copy.submit}
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}
