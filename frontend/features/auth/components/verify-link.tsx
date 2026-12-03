'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { buttonVariants } from '@/components/ui/button'
import { apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

/**
 * Redeems the emailed link. The token is in the URL fragment (#token=...), which browsers never send to a
 * server or put in a Referer header, so it stays out of every access log. It is cleared from the address bar
 * before the request, and the server accepts it once.
 */
export function VerifyLink() {
  const { dict } = useI18n()
  const copy = dict.auth
  const [failed, setFailed] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
    window.history.replaceState(null, '', window.location.pathname)
    if (!token) {
      // Reading the fragment needs the browser, so this check can only run in an effect.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed(true)
      return
    }
    apiRequest('/auth/verify', { method: 'POST', body: { token }, anonymous: true })
      .then(() => {
        // A full page load on purpose: the server layout reads the new session, and no state from before
        // sign-in survives. The CSRF token is fetched again on the first write.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign('/dashboard')
      })
      .catch(() => setFailed(true))
  }, [])

  if (failed) {
    return (
      <div role="alert" className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{copy.verifyFailedTitle}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.verifyFailed}</p>
        <Link href="/sign-in" className={buttonVariants()}>
          {copy.requestNew}
        </Link>
      </div>
    )
  }

  return (
    <div role="status" className="space-y-1.5">
      <h1 className="text-2xl font-semibold tracking-tight">{copy.verifyTitle}</h1>
      <p className="text-sm text-muted-foreground">{copy.verifying}</p>
    </div>
  )
}
