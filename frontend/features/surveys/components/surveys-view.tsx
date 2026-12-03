'use client'

import { useState } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'
import { pickLocalized } from '../localize'
import type { DistributionStat, Survey, SurveyResponse, ThemeInsight } from '../types'
import { DistributionPanel } from './distribution-panel'
import { ResponsesPanel } from './responses-panel'
import { SurveyBuilder } from './survey-builder'

const STATUS_TONE: Record<Survey['status'], StatusTone> = {
  draft: 'neutral',
  open: 'success',
  closed: 'warning',
}

interface SurveysViewProps {
  surveys: Survey[]
  responses: SurveyResponse[]
  themes: ThemeInsight[]
  distributions: DistributionStat[]
}

export function SurveysView({ surveys, responses, themes, distributions }: SurveysViewProps) {
  const { dict, format, locale } = useI18n()
  const [selectedId, setSelectedId] = useState<string | undefined>(surveys[0]?.id)
  const survey = surveys.find((item) => item.id === selectedId) ?? surveys[0]

  if (!survey) {
    return <EmptyState title={dict.surveys.list.empty} />
  }

  const surveyResponses = responses.filter((response) => response.surveyId === survey.id)
  const surveyThemes = themes.filter((theme) => theme.surveyId === survey.id)
  const surveyStats = distributions.filter((stat) => stat.surveyId === survey.id)

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <nav aria-label={dict.surveys.list.label}>
        <ul className="space-y-2">
          {surveys.map((item) => {
            const isSelected = item.id === survey.id
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    'w-full rounded-lg border border-border bg-card p-3 text-start transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    isSelected && 'border-primary bg-muted',
                  )}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="text-sm leading-snug font-medium">{pickLocalized(item.title, locale)}</span>
                    <StatusBadge tone={STATUS_TONE[item.status]}>{dict.surveys.status[item.status]}</StatusBadge>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {dict.surveys.audience[item.audience]} ·{' '}
                    {format(dict.surveys.list.questionCount, { count: item.questions.length })}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </nav>

      <section aria-labelledby="selected-survey-heading" className="min-w-0 space-y-4">
        <header className="space-y-1">
          <h2 id="selected-survey-heading" className="text-lg font-semibold text-balance">
            {pickLocalized(survey.title, locale)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {format(dict.surveys.list.closesOn, { date: formatDate(survey.closesOn, locale) })}
          </p>
        </header>

        <Tabs defaultValue="builder">
          <TabsList variant="line" className="flex-wrap">
            <TabsTrigger value="builder">{dict.surveys.tabs.builder}</TabsTrigger>
            <TabsTrigger value="distribution">{dict.surveys.tabs.distribution}</TabsTrigger>
            <TabsTrigger value="responses">{dict.surveys.tabs.responses}</TabsTrigger>
          </TabsList>
          <TabsContent value="builder" className="pt-4">
            <SurveyBuilder key={survey.id} survey={survey} />
          </TabsContent>
          <TabsContent value="distribution" className="pt-4">
            <DistributionPanel survey={survey} stats={surveyStats} />
          </TabsContent>
          <TabsContent value="responses" className="pt-4">
            <ResponsesPanel responses={surveyResponses} themes={surveyThemes} stats={surveyStats} />
          </TabsContent>
        </Tabs>
      </section>
    </div>
  )
}
