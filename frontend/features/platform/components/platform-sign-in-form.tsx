'use client'

import { useState, type FormEvent } from 'react'
import { z } from 'zod'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { platformRequest } from '@/features/platform/api'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const emailSchema = z.email()
const DEFAULT_LINK_MINUTES = 15

/** REG-1: Super Admin sign-in, step 1. The answer is the same whether or not the address is a Super Admin. */
export function PlatformSignInForm() {
  const { dict, format } = useI18n()
  const copy = dict.platform.signIn
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<{ email: string; minutes: number } | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = emailSchema.safeParse(email.trim())
    if (!result.success) return setError(copy.invalidEmail)
    setError('')
    setSending(true)
    try {
      const body = await platformRequest<{ linkMinutes?: number }>('/auth/link', {
        method: 'POST',
        body: { email: result.data },
        anonymous: true,
      })
      setSent({ email: result.data, minutes: body?.linkMinutes ?? DEFAULT_LINK_MINUTES })
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'rate_limited' ? copy.rateLimited : copy.unavailable)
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
        <Button variant="outline" onClick={() => setSent(null)}>
          {copy.another}
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <FormField id="platform-email" label={copy.email} error={error}>
        <Input
          id="platform-email"
          type="email"
          autoComplete="email"
          value={email}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'platform-email-error' : undefined}
          onChange={(event) => setEmail(event.target.value)}
        />
      </FormField>
      <Button type="submit" className="w-full" disabled={sending}>
        {sending ? copy.sending : copy.submit}
      </Button>
    </form>
  )
}
