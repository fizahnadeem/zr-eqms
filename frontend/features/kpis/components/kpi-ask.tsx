'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { KpiBarChart } from '@/features/kpis/components/kpi-bar-chart'
import type { KpiQuestion } from '@/features/kpis/types'
import { formatKpiValue } from '@/features/kpis/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function KpiAsk({ questions }: { questions: KpiQuestion[] }) {
  const { dict, locale } = useI18n()
  const lang = locale === 'ar' ? 'ar' : 'en'
  const [activeId, setActiveId] = useState<string | null>(null)
  const activeQuestion = questions.find((question) => question.id === activeId)

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 className="text-base font-medium">{dict.kpis.askTitle}</h3>
        <p className="text-sm text-muted-foreground">{dict.kpis.askDescription}</p>
      </div>

      <div role="group" aria-label={dict.kpis.askTitle} className="flex flex-wrap gap-2">
        {questions.map((question) => {
          const active = question.id === activeId
          return (
            <Button
              key={question.id}
              type="button"
              variant={active ? 'default' : 'outline'}
              aria-pressed={active}
              onClick={() => setActiveId(question.id)}
            >
              {question.prompt[lang]}
            </Button>
          )
        })}
      </div>

      {activeQuestion ? (
        <section
          aria-live="polite"
          className="space-y-5 rounded-xl border border-border bg-card p-4 text-card-foreground"
        >
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{dict.kpis.sampleAnswer}</p>
          <p className="text-base text-pretty">{activeQuestion.summary[lang]}</p>
          <KpiBarChart
            items={activeQuestion.chart.map((point) => ({
              key: point.label.en,
              label: point.label[lang],
              value: point.value,
              display: formatKpiValue(point.value, activeQuestion.chartUnit, lang),
            }))}
            max={Math.max(...activeQuestion.chart.map((point) => point.value))}
          />
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">{dict.kpis.pickQuestion}</p>
      )}
    </div>
  )
}
