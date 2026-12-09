'use client'

import { useCallback, useEffect, useState } from 'react'
import type { AdminUser, AuditEntry } from '@/features/admin/types'
import { useSession } from '@/features/auth/session-context'
import { apiRequest } from '@/lib/api/browser-client'
import { usePermissions } from '@/lib/hooks/use-permissions'
import type { RoleId } from '@/lib/permissions'
import { changeUserRole, inviteUser, setUserStatus, type InviteInput } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'

type LoadState = 'idle' | 'loading' | 'ready' | 'error'

/**
 * Users and audit log for the admin screen. Signed in: the API (GET/POST/PATCH /v1/users, GET /v1/audit-log),
 * which audits every change. Demo mode: the client store, which audits locally.
 */
export function useAdminData() {
  const session = useSession()
  const live = session !== null
  // Only administrators may read users and the audit log; other roles see the restricted notice, with no API call.
  const { canAdminister } = usePermissions()
  const fetchLive = live && canAdminister
  const storeUsers = useEqmsStore((state) => state.users)
  const storeEntries = useEqmsStore((state) => state.auditLog)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [entries, setEntries] = useState<AuditEntry[]>([])
  const [state, setState] = useState<LoadState>(fetchLive ? 'loading' : 'ready')

  const reload = useCallback(async () => {
    if (!fetchLive) return
    setState('loading')
    try {
      const [nextUsers, nextEntries] = await Promise.all([
        apiRequest<AdminUser[]>('/users'),
        apiRequest<AuditEntry[]>('/audit-log'),
      ])
      setUsers(nextUsers)
      setEntries(nextEntries)
      setState('ready')
    } catch {
      setState('error')
    }
  }, [fetchLive])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  async function changeRole(user: AdminUser, role: RoleId) {
    if (!live) return changeUserRole(user.id, user.name, role)
    await apiRequest(`/users/${user.id}`, { method: 'PATCH', body: { role } })
    await reload()
  }

  async function changeStatus(user: AdminUser, status: 'active' | 'suspended') {
    if (!live) return setUserStatus(user.id, user.name, status)
    await apiRequest(`/users/${user.id}`, { method: 'PATCH', body: { status } })
    await reload()
  }

  async function invite(input: InviteInput) {
    if (!live) return inviteUser(input)
    const body = { ...input, program: input.program || null, accessExpiresOn: input.accessExpiresOn || null }
    await apiRequest('/users', { method: 'POST', body })
    await reload()
  }

  /** Live only (phase 11, role scoping): a Dean's college or a Programme Coordinator's programmes. */
  async function setScope(user: AdminUser, scope: { collegeId?: string | null; programIds?: string[] }) {
    await apiRequest(`/users/${user.id}/scope`, { method: 'PUT', body: scope })
    await reload()
  }

  /** Live only (AUTH-3): forgets the person's university sign-in account; the API emails them. */
  async function clearSsoLink(user: AdminUser) {
    await apiRequest(`/users/${user.id}/sso-link`, { method: 'DELETE' })
    await reload()
  }

  /** Live only (phase 9): null removes the end, which the API refuses for External Reviewers. */
  async function setAccessEnd(user: AdminUser, accessExpiresOn: string | null) {
    await apiRequest(`/users/${user.id}`, { method: 'PATCH', body: { accessExpiresOn } })
    await reload()
  }

  return {
    live,
    currentUserId: session?.userId ?? null,
    users: live ? users : storeUsers,
    entries: live ? entries : storeEntries,
    state,
    reload,
    changeRole,
    changeStatus,
    invite,
    setAccessEnd,
    clearSsoLink,
    setScope,
  }
}
