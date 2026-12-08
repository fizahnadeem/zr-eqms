'use client'

import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { FormField } from '@/components/shared/form-field'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { platformRequest, rememberPlatformCsrf } from '@/features/platform/api'
import type { PlatformMe } from '@/features/platform/types'
import { useI18n } from '@/lib/i18n/i18n-context'

const CODE = /^\d{6}$/

/**
 * REG-1: Super Admin sign-in, step 2. The emailed token is in the URL fragment (never sent to a server or a
 * Referer), cleared from the address bar at once and kept in memory; it is redeemed together with the
 * authenticator code. A wrong code uses the link up, so a guess costs a new email.
 */
export function PlatformVerifyForm() {
  const { dict } = useI18n()
  const copy = dict.platform.verify
  // null until the fragment has been read in the browser; '' when there was none.
  const [token, setToken] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [failed, setFailed] = useState(false)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get('token')
    if (fromLink) window.history.replaceState(null, '', window.location.pathname)
    // Reading the fragment needs the browser, so this can only run in an effect. Under Strict Mode's second
    // run the fragment is gone already; the token read the first time is kept.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken((current) => current || fromLink || '')
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = code.replace(/\s/g, '')
    if (!CODE.test(value)) return setError(copy.codeRequired)
    setError('')
    setChecking(true)
    try {
      const me = await platformRequest<PlatformMe>('/auth/verify', {
        method: 'POST',
        body: { token, code: value },
        anonymous: true,
      })
      rememberPlatformCsrf(me.csrfToken)
      // A full page load: the console layout reads the new session on the server.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/platform/universities')
    } catch {
      setToken('')
      setFailed(true)
    } finally {
      setChecking(false)
    }
  }

  if (token === null) return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  if (failed || !token) {
    return (
      <div role="alert" className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{failed ? copy.failed : copy.noToken}</p>
        <Link href="/platform/sign-in" className={buttonVariants()}>
          {copy.newLink}
        </Link>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
      </div>
      <FormField id="platform-code" label={copy.code} error={error}>
        <Input
          id="platform-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          value={code}
          dir="ltr"
          className="font-mono tracking-widest"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'platform-code-error' : undefined}
          onChange={(event) => setCode(event.target.value)}
        />
      </FormField>
      <Button type="submit" className="w-full" disabled={checking}>
        {checking ? copy.checking : copy.submit}
      </Button>
    </form>
  )
}
