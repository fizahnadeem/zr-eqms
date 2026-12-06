import { cookies } from 'next/headers'
import type { PlatformMe } from '@/features/platform/types'
import { ApiUnavailableError, apiFetch } from '@/lib/api/server-client'

/** The signed-in Super Admin for this request (REG-1), or null. The API re-checks the session on every call. */
export async function getPlatformSession(): Promise<PlatformMe | null> {
  const cookieHeader = (await cookies()).toString()
  if (!cookieHeader) return null
  try {
    const response = await apiFetch('/v1/platform/auth/me', { headers: { cookie: cookieHeader } })
    if (!response.ok) return null
    return (await response.json()) as PlatformMe
  } catch (error) {
    if (error instanceof ApiUnavailableError) return null
    throw error
  }
}
