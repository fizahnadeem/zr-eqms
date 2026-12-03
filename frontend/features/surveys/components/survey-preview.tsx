'use client'

import { useI18n } from '@/lib/i18n/i18n-context'
import type { DraftQuestion } from './survey-question-editor'

export function SurveyPreview({ surveyId, questions }: { surveyId: string; questions: DraftQuestion[] }) {
  const { dict } = useI18n()
  const copy = dict.surveys.builder

  return (
    <aside aria-labelledby={`preview-heading-${surveyId}`} className="h-fit space-y-3 rounded-lg border border-border bg-muted/40 p-4 xl:sticky xl:top-20">
      <h3 id={`preview-heading-${surveyId}`} className="text-sm font-semibold">
        {copy.previewTitle}
      </h3>
      <ol className="space-y-3 text-sm">
        {questions.map((question) => (
          <li key={question.id} className="space-y-1">
            <p className="leading-relaxed">
              {question.promptEn || '—'}
              {question.required && <span className="ms-1 text-muted-foreground">({copy.required})</span>}
            </p>
            {question.type === 'single' && (
              <ul className="list-disc ps-4 text-muted-foreground">
                {question.optionsText
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .map((line) => (
                    <li key={line}>{line}</li>
                  ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.translationNote}</p>
    </aside>
  )
}
