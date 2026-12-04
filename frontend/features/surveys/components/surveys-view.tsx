'use client'

import { useState } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useSession } from '@/features/auth/session-context'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'
import { pickLocalized } from '../localize'
import type { Survey, SurveyLocale } from '../types'
import { useSurveys } from '../use-surveys'
import { SURVEY_STATUS_TONE } from '../utils'
import { SurveyBuilder } from './survey-builder'
import { SurveyResults } from './survey-results'
import { SurveyShare } from './survey-share'

/** Surveys come only from the university's records (phase 8); without a session there is nothing to show. */
export function SurveysView() {
  const { dict } = useI18n()
  const session = useSession()
  if (!session) return <EmptyState title={dict.surveys.signedOut.title} description={dict.surveys.signedOut.description} />
  return <LiveSurveys />
}

function LiveSurveys() {
  const { dict, format, locale } = useI18n()
  const copy = dict.surveys
  const { canEdit } = usePermissions()
  const data = useSurveys()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const surveyLocale: SurveyLocale = locale === 'ar' ? 'ar' : 'en'
  const survey = data.surveys.find((item) => item.id === selectedId) ?? data.surveys[0]

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'loading') return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  if (creating) {
    return (
      <section aria-labelledby="new-survey-heading" className="space-y-4">
        <h2 id="new-survey-heading" className="text-lg font-semibold">{copy.builder.newTitle}</h2>
        <SurveyBuilder
          survey={null}
          onCancel={() => setCreating(false)}
          onSave={async (input) => {
            const created = await data.create(input)
            setSelectedId(created.id)
            setCreating(false)
          }}
        />
      </section>
    )
  }

  return (
    <div className="space-y-4">
      {!canEdit && <ReadOnlyNotice />}
      {canEdit && (
        <Button type="button" onClick={() => setCreating(true)}>
          {copy.newSurvey}
        </Button>
      )}
      {!survey ? (
        <EmptyState title={copy.empty.title} description={canEdit ? copy.empty.description : copy.empty.readOnly} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <nav aria-label={copy.list.label}>
            <ul className="space-y-2">
              {data.surveys.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={item.id === survey.id}
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      'w-full rounded-lg border border-border bg-card p-3 text-start transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      item.id === survey.id && 'border-primary bg-muted',
                    )}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm leading-snug font-medium">{pickLocalized(item.title, surveyLocale)}</span>
                      <StatusBadge tone={SURVEY_STATUS_TONE[item.status]}>{copy.status[item.status]}</StatusBadge>
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {copy.audience[item.audience]} · {format(copy.list.questionCount, { count: item.questions.length })} ·{' '}
                      {format(copy.list.responseCount, { count: item.responses })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <section aria-labelledby="selected-survey-heading" className="min-w-0 space-y-4">
            <h2 id="selected-survey-heading" className="text-lg font-semibold text-balance">
              {pickLocalized(survey.title, surveyLocale)}
            </h2>
            <Tabs key={survey.id} defaultValue={survey.status === 'draft' ? 'questions' : 'results'}>
              <TabsList variant="line" className="flex-wrap">
                <TabsTrigger value="questions">{copy.tabs.questions}</TabsTrigger>
                <TabsTrigger value="share">{copy.tabs.share}</TabsTrigger>
                <TabsTrigger value="results">{copy.tabs.results}</TabsTrigger>
              </TabsList>
              <TabsContent value="questions" className="pt-4">
                {survey.status === 'draft' && canEdit ? (
                  <SurveyBuilder survey={survey} onSave={(input) => data.update(survey.id, input)} />
                ) : (
                  <QuestionList survey={survey} locale={surveyLocale} note={survey.status === 'draft' ? undefined : copy.builder.lockedNote} />
                )}
              </TabsContent>
              <TabsContent value="share" className="pt-4">
                <SurveyShare survey={survey} canEdit={canEdit} onStatus={(status) => data.setStatus(survey.id, status)} />
              </TabsContent>
              <TabsContent value="results" className="pt-4">
                <SurveyResults survey={survey} canEdit={canEdit} />
              </TabsContent>
            </Tabs>
          </section>
        </div>
      )}
    </div>
  )
}

function QuestionList({ survey, locale, note }: { survey: Survey; locale: SurveyLocale; note?: string }) {
  const { dict } = useI18n()
  return (
    <div className="max-w-2xl space-y-3">
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      <ol className="list-decimal space-y-2 ps-5 text-sm">
        {survey.questions.map((question) => (
          <li key={question.id}>
            {pickLocalized(question.prompt, locale)}{' '}
            <span className="text-muted-foreground">({dict.surveys.questionType[question.type]})</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
