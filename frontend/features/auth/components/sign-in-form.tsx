'use client'

import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { z } from 'zod'
import { FormField } from '@/components/shared/form-field'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const emailSchema = z.email()
const DEFAULT_LINK_MINUTES = 15

interface SignInFormProps {
  /** True when no backend session is required: the demo workspace stays one click away. */
  demoAvailable: boolean
}

/**
 * AUTH-1: invite-only sign-in by emailed link. The answer is the same whether or not the address has an
 * invitation, so the form never reveals who has an account.
 */
export function SignInForm({ demoAvailable }: SignInFormProps) {
  const { dict, format } = useI18n()
  const copy = dict.auth
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<{ email: string; minutes: number } | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = emailSchema.safeParse(email.trim())
    if (!result.success) {
      setError(copy.invalidEmail)
      return
    }
    setError('')
    setSending(true)
    try {
      const body = await apiRequest<{ linkMinutes?: number }>('/auth/link', {
        method: 'POST',
        body: { email: result.data },
        anonymous: true,
      })
      setSent({ email: result.data, minutes: body?.linkMinutes ?? DEFAULT_LINK_MINUTES })
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'rate_limited') setError(copy.rateLimited)
      else if (demoAvailable) setSent({ email: result.data, minutes: DEFAULT_LINK_MINUTES })
      else setError(copy.unavailable)
    } finally {
      setSending(false)
    }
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
