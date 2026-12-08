'use client'

import { useCallback, useEffect, useState } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { SsoState } from '@/features/sso/types'
import { apiRequest } from '@/lib/api/browser-client'
import { formatDateTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/** AUTH-3: the university's single sign-on, read-only. Only the Super Admin changes it, on request by email. */
export function SsoPanel() {
  const { dict, format, locale } = useI18n()
  const copy = dict.admin.sso
  const [data, setData] = useState<SsoState | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await apiRequest<SsoState>('/sso'))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  if (failed) return <ErrorState onRetry={() => void load()} />
  if (!data) return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  return (
    <Card data-testid="sso-panel">
      <CardHeader>
        <CardTitle>
          <h2>{copy.title}</h2>
        </CardTitle>
        <CardDescription>{format(copy.contact, { email: data.supportEmail })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!data.configured ? (
          <p>{copy.notConfigured}</p>
        ) : (
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">{copy.mode}</dt>
              <dd>{copy.modes[data.mode]}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{copy.provider}</dt>
              <dd>{data.provider ? dict.platform.sso.providers[data.provider] : ''}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{copy.domains}</dt>
              <dd>{data.domains.join(', ')}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{copy.lastSuccess}</dt>
              <dd>{data.lastSuccessAt ? formatDateTime(data.lastSuccessAt, locale) : copy.never}</dd>
            </div>
          </dl>
        )}
        <ul className="list-disc space-y-1 ps-5 text-muted-foreground">
          <li>{copy.sessions}</li>
          <li>{copy.removal}</li>
          <li>{copy.breakGlass}</li>
          <li>{copy.clearing}</li>
        </ul>
      </CardContent>
    </Card>
  )
}
