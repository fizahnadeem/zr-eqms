'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

interface DevUser {
  email: string
  name: string
  role: string
}

/**
 * Local testing only. The API answers /auth/dev-sign-in only when DEV_SIGN_IN=true on a *.localhost address with
 * the email outbox, so on a real site the request gets 404 and nothing is shown.
 */
export function DevSignIn() {
  const { dict } = useI18n()
  const copy = dict.auth
  const roles = dict.shell.roles as Record<string, string>
  const [users, setUsers] = useState<DevUser[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    apiRequest<DevUser[]>('/auth/dev-sign-in', { anonymous: true })
      .then((list) => setUsers(list ?? []))
      .catch(() => setUsers([]))
  }, [])

  async function signIn(email: string) {
    setBusy(email)
    setFailed(false)
    try {
      await apiRequest('/auth/dev-sign-in', { method: 'POST', body: { email }, anonymous: true })
      // A full page load, as after an emailed link: the server layout reads the new session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/dashboard')
    } catch {
      setFailed(true)
      setBusy(null)
    }
  }

  if (users.length === 0) return null
  return (
    <section aria-labelledby="dev-sign-in-title" className="space-y-3 border-t border-dashed border-border pt-4">
      <div className="space-y-1">
        <h2 id="dev-sign-in-title" className="text-sm font-semibold">
          {copy.devTitle}
        </h2>
        <p className="text-xs text-muted-foreground">{copy.devNote}</p>
      </div>
      <ul className="space-y-2">
        {users.map((user) => (
          <li key={user.email}>
            <Button
              variant="outline"
              className="h-auto w-full justify-between gap-3 py-2 text-start"
              disabled={busy !== null}
              onClick={() => void signIn(user.email)}
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{user.name}</span>
                <span className="block truncate text-xs text-muted-foreground" dir="ltr">
                  {user.email}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{roles[user.role] ?? user.role}</span>
            </Button>
          </li>
        ))}
      </ul>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {copy.devFailed}
        </p>
      )}
    </section>
  )
}
