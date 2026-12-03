'use client'

import { EmptyState } from '@/components/shared/empty-state'
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import { formatNumber, formatPercent } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'
import type { DistributionStat, Sentiment, SurveyResponse, ThemeInsight } from '../types'

const SENTIMENTS: Sentiment[] = ['positive', 'neutral', 'negative']

const SENTIMENT_TONE: Record<Sentiment, StatusTone> = {
  positive: 'success',
  neutral: 'neutral',
  negative: 'danger',
}

const SENTIMENT_BAR: Record<Sentiment, string> = {
  positive: 'bg-success',
  neutral: 'bg-muted-foreground',
  negative: 'bg-destructive',
}

interface ResponsesPanelProps {
  responses: SurveyResponse[]
  themes: ThemeInsight[]
  stats: DistributionStat[]
}

export function ResponsesPanel({ responses, themes, stats }: ResponsesPanelProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.surveys.responses

  if (responses.length === 0) {
    return <EmptyState title={copy.empty} />
  }

  const sent = stats.reduce((total, stat) => total + stat.sent, 0)
  const completed = stats.reduce((total, stat) => total + stat.completed, 0)
  const completionRate = sent > 0 ? (completed / sent) * 100 : 0

  const totalMentions = themes.reduce((total, theme) => total + theme.mentions, 0)
  const sentimentShares = SENTIMENTS.map((sentiment) => {
    const mentions = themes
      .filter((theme) => theme.sentiment === sentiment)
      .reduce((total, theme) => total + theme.mentions, 0)
    return { sentiment, share: totalMentions > 0 ? (mentions / totalMentions) * 100 : 0 }
  })
  const orderedThemes = [...themes].sort((a, b) => b.mentions - a.mentions)

  return (
    <div className="space-y-6">
      <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm leading-relaxed">{copy.aiNotice}</p>

      <dl className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4">
          <dt className="text-sm text-muted-foreground">{copy.total}</dt>
          <dd className="text-2xl font-semibold">{formatNumber(responses.length, locale)}</dd>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <dt className="text-sm text-muted-foreground">{copy.completionRate}</dt>
          <dd className="text-2xl font-semibold">{formatPercent(completionRate, locale)}</dd>
        </div>
      </dl>

      <section aria-labelledby="sentiment-heading" className="space-y-3">
        <h3 id="sentiment-heading" className="text-sm font-semibold">
          {copy.sentiment}
        </h3>
        <ul className="space-y-3">
          {sentimentShares.map(({ sentiment, share }) => (
            <li key={sentiment} className="space-y-1">
              <div className="flex items-center justify-between text-sm">
                <span>{copy[sentiment]}</span>
                <span className="text-muted-foreground">{formatPercent(share, locale)}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className={cn('h-full rounded-full', SENTIMENT_BAR[sentiment])} style={{ width: `${share}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="themes-heading" className="space-y-3">
        <h3 id="themes-heading" className="text-sm font-semibold">
          {copy.themes}
        </h3>
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {orderedThemes.map((theme) => (
            <li key={theme.theme} className="space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{theme.theme}</p>
                <div className="flex items-center gap-2">
                  <StatusBadge tone={SENTIMENT_TONE[theme.sentiment]}>{copy[theme.sentiment]}</StatusBadge>
                  <span className="text-xs text-muted-foreground">{format(copy.mentions, { count: theme.mentions })}</span>
                </div>
              </div>
              <p className="border-s-2 border-border ps-3 text-sm leading-relaxed text-muted-foreground">
                <span className="block text-xs">{copy.quote}</span>
                {`\u201C${theme.quote}\u201D`}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
