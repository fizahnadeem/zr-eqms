'use client'

import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { z } from 'zod'
import { FormField } from '@/components/shared/form-field'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { DiscoverResult } from '@/features/sso/types'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const emailSchema = z.email()
const DEFAULT_LINK_MINUTES = 15

interface SignInFormProps {
  /** True when no backend session is required: the demo workspace stays one click away. */
  demoAvailable: boolean
}

type SsoChoice = { email: string; mode: 'optional' | 'required'; startUrl: string }

/**
 * AUTH-1: invite-only sign-in by emailed link. The answer is the same whether or not the address has an
 * invitation, so the form never reveals who has an account.
 *
 * AUTH-3: the email's domain is checked first. When the domain belongs to a university that signs in with its
 * own provider, the form offers that sign-in, and still an emailed link (in Required mode, only for the roles
 * that keep it). The check is by domain only, so it reveals nothing about the address itself.
 */
export function SignInForm({ demoAvailable }: SignInFormProps) {
  const { dict, format } = useI18n()
  const copy = dict.auth
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<{ email: string; minutes: number } | null>(null)
  const [sso, setSso] = useState<SsoChoice | null>(null)

  async function discover(address: string): Promise<SsoChoice | null> {
    try {
      const body = await apiRequest<DiscoverResult>('/auth/sso/discover', {
        method: 'POST',
        body: { email: address },
        anonymous: true,
      })
      return body?.sso ? { email: address, ...body.sso } : null
    } catch {
      return null // the emailed link still works; /auth/link reports any real outage
    }
  }

  async function sendLink(address: string) {
    setError('')
    setSending(true)
    try {
      const body = await apiRequest<{ linkMinutes?: number }>('/auth/link', {
        method: 'POST',
        body: { email: address },
        anonymous: true,
      })
      setSso(null)
      setSent({ email: address, minutes: body?.linkMinutes ?? DEFAULT_LINK_MINUTES })
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'rate_limited') setError(copy.rateLimited)
      else if (demoAvailable) setSent({ email: address, minutes: DEFAULT_LINK_MINUTES })
      else setError(copy.unavailable)
    } finally {
      setSending(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = emailSchema.safeParse(email.trim())
    if (!result.success) {
      setError(copy.invalidEmail)
      return
    }
    setError('')
    setSending(true)
    const choice = await discover(result.data)
    if (choice) {
      setSending(false)
      setSso(choice)
      return
    }
    await sendLink(result.data)
  }

  if (sent) {
    return (
      <div className="space-y-4" role="status">
        <h2 className="text-lg font-semibold">{copy.sentTitle}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {format(copy.sentBody, { email: sent.email, minutes: sent.minutes })}
        </p>
        {demoAvailable && <p className="text-sm text-muted-foreground">{copy.demoNote}</p>}
        <div className="flex flex-wrap gap-2">
          {demoAvailable && (
            <Link href="/dashboard" className={buttonVariants()}>
              {copy.continue}
            </Link>
          )}
          <Button variant="outline" onClick={() => setSent(null)}>
            {copy.another}
          </Button>
        </div>
      </div>
    )
  }

  if (sso) {
    return (
      <div className="space-y-4">
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold">{copy.ssoTitle}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{format(copy.ssoBody, { email: sso.email })}</p>
        </div>
        {/* A full navigation: the API redirects to the university's sign-in page. */}
        <a href={sso.startUrl} className={buttonVariants({ className: 'w-full' })}>
          {copy.ssoContinue}
        </a>
        <div className="space-y-2 border-t border-border pt-4">
          {sso.mode === 'required' && <p className="text-xs text-muted-foreground">{copy.ssoRequiredNote}</p>}
          <Button type="button" variant="outline" className="w-full" disabled={sending} onClick={() => sendLink(sso.email)}>
            {sending ? copy.sending : sso.mode === 'required' ? copy.ssoBreakGlass : copy.ssoLinkInstead}
          </Button>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => setSso(null)}>
          {copy.another}
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <FormField id="sign-in-email" label={copy.email} error={error}>
        <Input
          id="sign-in-email"
          type="email"
          autoComplete="email"
          value={email}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'sign-in-email-error' : undefined}
          onChange={(event) => setEmail(event.target.value)}
        />
      </FormField>
      <Button type="submit" className="w-full" disabled={sending}>
        {sending ? copy.sending : copy.submit}
      </Button>
    </form>
  )
}
