'use client'

import { useSession } from '@/features/auth/session-context'

/** The university the dashboard reflects: the signed-in person's. Nothing in demo mode. */
export function DashboardContext() {
  const session = useSession()
  return session ? <p className="text-sm font-medium text-muted-foreground">{session.universityName}</p> : null
}
