'use client'

import { useState } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { RaiseFindingDialog } from '@/features/audits/components/raise-finding-dialog'
import { useI18n } from '@/lib/i18n/i18n-context'
import { pickLocalized } from '../localize'
import type { Survey, SurveyLocale } from '../types'
import { useSurveyResults } from '../use-surveys'
import { sharePercent } from '../utils'
import { ResultBars } from './result-bars'

/** SUR-1 analysis: counts per answer, the mean rating and the newest open-text answers. No respondent is identified. */
export function SurveyResults({ survey, canEdit }: { survey: Survey; canEdit: boolean }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.surveys.results
  const { results, failed, retry } = useSurveyResults(survey.id, survey.responses)
  const [raising, setRaising] = useState(false)
  const surveyLocale: SurveyLocale = locale === 'ar' ? 'ar' : 'en'
  const title = pickLocalized(survey.title, surveyLocale)

  if (failed) return <ErrorState onRetry={retry} />
  if (!results) return <p className="text-sm text-muted-foreground" aria-busy="true">{dict.common.loading}</p>

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          <span className="text-2xl font-semibold tabular-nums">{results.responses}</span>{' '}
          <span className="text-muted-foreground">{copy.responses}</span>
          {results.responses > 0 && (
            <span className="ms-2 text-muted-foreground">
              {(['en', 'ar', 'ur'] as const)
                .filter((language) => results.byLanguage[language])
                .map((language) => format(copy.byLanguage, { language: copy.languages[language], count: results.byLanguage[language] ?? 0 }))
                .join(' · ')}
            </span>
          )}
        </p>
        {canEdit && results.responses > 0 && (
          <Button type="button" variant="outline" onClick={() => setRaising(true)}>
            {copy.raiseFinding}
          </Button>
        )}
      </div>
      {results.responses === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.empty}</p>
      ) : (
        <ol className="space-y-4">
          {results.questions.map((result, index) => {
            const question = survey.questions.find((item) => item.id === result.questionId)
            if (!question) return null
            const bars =
              question.type === 'rating'
                ? ['5', '4', '3', '2', '1'].map((score) => ({ key: score, label: score, count: result.counts[score] ?? 0 }))
                : question.options.map((option) => ({ key: option.value, label: pickLocalized(option.label, surveyLocale), count: result.counts[option.value] ?? 0 }))
            return (
              <li key={result.questionId} className="space-y-3 rounded-lg border border-border bg-card p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium">{`${index + 1}. ${pickLocalized(question.prompt, surveyLocale)}`}</h3>
                  <p className="text-xs text-muted-foreground">{format(copy.answered, { count: result.answered })}</p>
                </div>
                {question.type === 'rating' && result.mean !== null && (
                  <p className="text-sm">{format(copy.mean, { mean: result.mean.toLocaleString(locale === 'ar' ? 'ar' : 'en', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}</p>
                )}
                {question.type === 'text' ? (
                  result.texts.length > 0 ? (
                    <ul className="space-y-2 text-sm">
                      {result.texts.map((text, position) => (
                        <li key={position} className="rounded-md bg-muted/50 px-3 py-2 leading-relaxed">
                          {text}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">{copy.noText}</p>
                  )
                ) : (
                  <ResultBars bars={bars.map((bar) => ({ ...bar, percent: sharePercent(bar.count, result.answered) }))} />
                )}
              </li>
            )
          })}
        </ol>
      )}
      {raising && (
        <RaiseFindingDialog source="survey" sourceId={survey.id} sourceLabel={title} onOpenChange={setRaising} />
      )}
    </div>
  )
}
