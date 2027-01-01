'use client'

import { useSession } from '@/features/auth/session-context'
import { canAdminister, canApprove, canEdit, canLinkMoodle, canReview } from '@/lib/permissions'
import { useEqmsStore } from '@/lib/store/eqms-store'

/** The signed-in user's role and rights. Without a session (demo mode) the demo role switcher decides. */
export function usePermissions() {
  const session = useSession()
  const demoRole = useEqmsStore((state) => state.role)
  const role = session?.role ?? demoRole
  return {
    role,
    signedIn: session !== null,
    canEdit: canEdit(role),
    canApprove: canApprove(role),
    canReview: canReview(role),
    canLinkMoodle: canLinkMoodle(role),
    canAdminister: canAdminister(role),
  }
}
