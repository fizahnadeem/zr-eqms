'use client'

import { AlertTriangle, Info, Sparkles, Timer } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { usePlan } from '@/features/auth/use-plan'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { digestErrorText } from '@/features/dashboard/digest-error'
import type { Digest, Insight } from '@/features/dashboard/types'
import { apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const TONES: Record<Insight['severity'], StatusTone> = { high: 'danger', medium: 'warning', low: 'neutral' }
const ICONS = { high: AlertTriangle, medium: Timer, low: Info } as const
const SHOWN_CODES = 3

/**
 * Insights (phase 11): signals worked out from live records, each naming its records, and an AI digest on request.
 * The digest is an AI suggestion written only from these signals; it is never saved.
 */
export function InsightsCard() {
  const { dict, format, locale } = useI18n()
  const copy = dict.dashboard.insights
  const { has } = usePlan()
  const { canEdit } = usePermissions() // the digest spends model tokens: Edit right, like the assistant
  const [items, setItems] = useState<Insight[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [digest, setDigest] = useState<Digest | null>(null)
  const [digestState, setDigestState] = useState<'idle' | 'working' | 'failed'>('idle')
  const [digestError, setDigestError] = useState('')

  const load = useCallback(async () => {
    setFailed(false)
    try {
      setItems((await apiRequest<{ insights: Insight[] }>('/dashboard/insights')).insights)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function writeDigest() {
    setDigestState('working')
    try {
      setDigest(await apiRequest<Digest>('/dashboard/insights/digest', { method: 'POST', body: { locale } }))
      setDigestState('idle')
    } catch (failure) {
      setDigest(null)
      setDigestError(digestErrorText(failure, dict, locale, format))
      setDigestState('failed')
    }
  }

  return (
    <Card data-testid="insights-card">
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {failed ? (
          <ErrorState onRetry={() => void load()} />
        ) : items === null ? (
          <p aria-busy="true" className="text-sm text-muted-foreground">
            {dict.common.loading}
          </p>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.none}</p>
        ) : (
          <>
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <li key={item.kind} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium">{format(copy.kinds[item.kind], { count: item.count })}</p>
                    {item.codes.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        <bdi dir="ltr">{item.codes.slice(0, SHOWN_CODES).join(' · ')}</bdi>
                        {item.codes.length > SHOWN_CODES && ` ${format(copy.more, { count: item.codes.length - SHOWN_CODES })}`}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={TONES[item.severity]} icon={ICONS[item.severity]}>
                      {copy.severity[item.severity]}
                    </StatusBadge>
                    <Link href={item.href} className="text-sm font-medium text-brand underline-offset-4 hover:underline">
                      {copy.open}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
            {has('ai') && canEdit && (
              <div className="space-y-3">
                {digest === null ? (
                  <Button type="button" size="sm" variant="outline" disabled={digestState === 'working'} onClick={() => void writeDigest()}>
                    <Sparkles aria-hidden="true" />
                    {digestState === 'working' ? copy.digestWorking : copy.digest}
                  </Button>
                ) : (
                  <div role="region" aria-label={copy.digestTitle} className="space-y-2 rounded-lg border border-dashed border-brand/50 bg-brand-subtle/40 p-4">
                    <p className="text-xs font-medium tracking-wide text-brand uppercase">{copy.digestTitle}</p>
                    {digest.status === 'drafted' ? (
                      <>
                        <p dir="auto" className="text-sm leading-relaxed whitespace-pre-line">
                          {digest.text}
                        </p>
                        <p className="text-xs text-muted-foreground">{copy.digestNote}</p>
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">{copy.digestRejected}</p>
                    )}
                    <Button type="button" size="sm" variant="ghost" onClick={() => setDigest(null)}>
                      {copy.close}
                    </Button>
                  </div>
                )}
                {digestState === 'failed' && (
                  <p role="alert" className="text-sm text-destructive">
                    {digestError || copy.digestFailed}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
