'use client'

import { createContext, useContext, useEffect } from 'react'
import { SESSION_CHECK_EVENT } from '@/lib/api/browser-client'
import type { SessionUser } from './types'

const SessionContext = createContext<SessionUser | null>(null)
const CHECK_INTERVAL_MS = 2000

/**
 * Provides the signed-in user from the server layout. Null means demo mode (no backend session).
 * The session cookie is shared by every tab, so signing out or in as someone else in one tab leaves the others
 * showing the old person's screens. When a tab regains focus, or an API call is refused, it asks the API who is
 * signed in: no one sends it to sign-in, someone else (or a changed role) reloads it.
 */
export function SessionProvider({ session, children }: { session: SessionUser | null; children: React.ReactNode }) {
  const userId = session?.userId
  const role = session?.role

  useEffect(() => {
    if (!userId) return
    let lastCheck = 0
    async function check() {
      const now = Date.now()
      if (now - lastCheck < CHECK_INTERVAL_MS) return
      lastCheck = now
      let response: Response
      try {
        response = await fetch('/api/v1/auth/me', { credentials: 'same-origin', cache: 'no-store' })
      } catch {
        return
      }
      // Full page loads on purpose: they drop every in-memory trace of the previous session (store, CSRF token).
      if (response.status === 401) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign('/sign-in')
        return
      }
      if (!response.ok) return
      const me = (await response.json().catch(() => null)) as { userId?: string; role?: string } | null
      if (me && (me.userId !== userId || me.role !== role)) window.location.reload()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    window.addEventListener(SESSION_CHECK_EVENT, check)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener(SESSION_CHECK_EVENT, check)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [userId, role])

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
}

export function useSession(): SessionUser | null {
  return useContext(SessionContext)
}
