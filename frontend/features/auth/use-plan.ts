'use client'

import { useSession } from '@/features/auth/session-context'
import type { PlanFeature } from '@/features/auth/types'

/**
 * What the university's plan includes (COM-1). Signed out (the demo workspace) everything shows. The API enforces
 * the plan itself (402 plan_required); this only decides what to show.
 */
export function usePlan() {
  const session = useSession()
  return {
    plan: session?.plan ?? null,
    has: (feature: PlanFeature) => session === null || (session.features ?? []).includes(feature),
  }
}
