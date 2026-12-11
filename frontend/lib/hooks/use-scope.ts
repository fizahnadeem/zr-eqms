'use client'

import { useEffect, useState } from 'react'
import { useSession } from '@/features/auth/session-context'
import { apiRequest } from '@/lib/api/browser-client'

/** GET /v1/me/scope (phase 11, role scoping). The API checks scope itself; this only decides what to show. */
export interface MyScope {
  whole: boolean
  programIds: string[]
  courseIds: string[]
  seenProgramIds: string[]
}

export interface ScopeChecks {
  /** False until the scope has loaded, so change buttons never flash for people outside the scope. */
  ready: boolean
  changesProgram: (programId: string) => boolean
  changesCourse: (courseId: string) => boolean
}

/** What the signed-in person may change. Demo mode (no session) has no scoping: everything is allowed. */
export function useScope(): ScopeChecks {
  const live = useSession() !== null
  const [scope, setScope] = useState<MyScope | null>(null)

  useEffect(() => {
    if (!live) return
    let active = true
    apiRequest<MyScope>('/me/scope')
      .then((next) => active && setScope(next))
      .catch(() => active && setScope({ whole: false, programIds: [], courseIds: [], seenProgramIds: [] }))
    return () => {
      active = false
    }
  }, [live])

  if (!live) return { ready: true, changesProgram: () => true, changesCourse: () => true }
  return {
    ready: scope !== null,
    changesProgram: (id) => !!scope && (scope.whole || scope.programIds.includes(id)),
    changesCourse: (id) => !!scope && (scope.whole || scope.courseIds.includes(id)),
  }
}
