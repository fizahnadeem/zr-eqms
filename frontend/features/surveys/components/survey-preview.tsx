'use client'

import { useI18n } from '@/lib/i18n/i18n-context'
import { parseOptions, type DraftQuestion } from '../draft'

export function SurveyPreview({ formId, questions }: { formId: string; questions: DraftQuestion[] }) {
  const { dict } = useI18n()
  const copy = dict.surveys.builder

  return (
    <aside aria-labelledby={`preview-heading-${formId}`} className="h-fit space-y-3 rounded-lg border border-border bg-muted/40 p-4 xl:sticky xl:top-20">
      <h3 id={`preview-heading-${formId}`} className="text-sm font-semibold">
        {copy.previewTitle}
      </h3>
      <ol className="list-decimal space-y-3 ps-4 text-sm">
        {questions.map((question) => (
          <li key={question.id} className="space-y-1">
            <p className="leading-relaxed">
              {question.prompt.en || '—'}
              {!question.required && <span className="ms-1 text-muted-foreground">({copy.optional})</span>}
            </p>
            {question.type === 'rating' && <p className="text-xs text-muted-foreground">1 · 2 · 3 · 4 · 5</p>}
            {question.type === 'single' && (
              <ul className="list-disc ps-4 text-muted-foreground">
                {parseOptions(question.optionsText).map((option) => (
                  <li key={option.value}>{option.label.en}</li>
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
