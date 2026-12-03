'use client'

import { createContext, useContext } from 'react'
import type { SessionUser } from './types'

const SessionContext = createContext<SessionUser | null>(null)

/** Provides the signed-in user from the server layout. Null means demo mode (no backend session). */
export function SessionProvider({ session, children }: { session: SessionUser | null; children: React.ReactNode }) {
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
}

export function useSession(): SessionUser | null {
  return useContext(SessionContext)
}
