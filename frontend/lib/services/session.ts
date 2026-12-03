import { cookies } from 'next/headers'
import { cache } from 'react'
import type { SessionUser } from '@/features/auth/types'
import { ApiUnavailableError, apiFetch } from '@/lib/api/server-client'

/** True on the VM: every app page needs a signed-in user. Locally and in Playwright the sample workspace opens. */
export function isAuthRequired(): boolean {
  return process.env.AUTH_REQUIRED === 'true'
}

/**
 * The signed-in user for this request, or null when signed out or when no API is configured (demo mode).
 * Cached per request, so the layout and a page share one lookup.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const cookieHeader = (await cookies()).toString()
  if (!cookieHeader) return null
  try {
    const response = await apiFetch('/v1/auth/me', { headers: { cookie: cookieHeader } })
    if (!response.ok) return null
    return (await response.json()) as SessionUser
  } catch (error) {
    if (error instanceof ApiUnavailableError) return null
    throw error
  }
})
