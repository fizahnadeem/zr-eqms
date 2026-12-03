'use client'

import { toast } from 'sonner'
import { AiSuggestionFrame } from '@/components/shared/ai-suggestion-frame'
import { EvidenceLink } from '@/components/shared/evidence-link'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { Insight } from '@/features/dashboard/types'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { setInsightStatus } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'

export function InsightsCard({ insights }: { insights: Insight[] }) {
  const { dict } = useI18n()
  const copy = dict.dashboard.insights
  const { canReview } = usePermissions()
  const statuses = useEqmsStore((state) => state.insightStatus)

  function decide(insight: Insight, status: 'accepted' | 'dismissed') {
    setInsightStatus(insight.id, insight.title, status)
    toast.success(status === 'accepted' ? copy.accepted : copy.dismissed)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-3">
          {insights.map((insight) => {
            const status = statuses[insight.id] ?? 'open'
            const body = (
              <div className="space-y-2">
                <p className="text-sm leading-relaxed">{insight.title}</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {copy.source} <EvidenceLink code={insight.sourceCode} label={insight.sourceLabel} />
                  </span>
                  {status === 'open' ? (
                    canReview && (
                      <span className="flex gap-2">
                        <Button size="sm" onClick={() => decide(insight, 'accepted')}>
                          {dict.common.accept}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => decide(insight, 'dismissed')}>
                          {dict.common.dismiss}
                        </Button>
                      </span>
                    )
                  ) : (
                    <StatusBadge tone={status === 'accepted' ? 'success' : 'neutral'}>
                      {status === 'accepted' ? dict.dashboard.accepted : dict.dashboard.dismissed}
                    </StatusBadge>
                  )}
                </div>
              </div>
            )
            return (
              <li key={insight.id}>
                {status === 'open' ? (
                  <AiSuggestionFrame label={dict.common.aiSuggestion} className="p-3">
                    {body}
                  </AiSuggestionFrame>
                ) : (
                  <div className="rounded-lg border border-border p-3">{body}</div>
                )}
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}
