'use client'

import { addDays, nowIso, today } from '@/lib/clock'
import { DELETION_WINDOW_DAYS } from '@/lib/constants'
import type { RoleId } from '@/lib/permissions'
import { updateAudited } from '../eqms-store'

export function changeUserRole(userId: string, userName: string, role: RoleId) {
  updateAudited('roleChanged', `${userName}: ${role}`, (current) => ({
    ...current,
    users: current.users.map((user) => (user.id === userId ? { ...user, role } : user)),
  }))
}

export interface InviteInput {
  email: string
  name: string
  role: RoleId
  program: string
  /** Last day of access, YYYY-MM-DD, or '' for none (the API applies the reviewer default). */
  accessExpiresOn: string
}

/** Demo mode only: with a session, invitations go to POST /v1/users. */
export function inviteUser(input: InviteInput) {
  updateAudited('userInvited', input.name, (current) => ({
    ...current,
    users: [
      ...current.users,
      {
        id: `usr-local-${current.users.length + 1}`,
        ...input,
        accessExpiresOn: input.accessExpiresOn || null,
        accessExpired: false,
        status: 'invited',
        lastActive: nowIso(),
      },
    ],
  }))
}

export function setUserStatus(userId: string, userName: string, status: 'active' | 'suspended') {
  updateAudited(status === 'suspended' ? 'accountSuspended' : 'accountReactivated', userName, (current) => ({
    ...current,
    users: current.users.map((user) => (user.id === userId ? { ...user, status } : user)),
  }))
}

export function recordExport(dataset: string) {
  updateAudited('recordsExported', `${dataset} (CSV)`, (current) => current)
}

/** EVD-3: the request is recorded now; the backend deletes files, text, embeddings and backups within the window. */
export function requestDataDeletion() {
  const requestedOn = today()
  updateAudited('deletionRequested', `Due by ${addDays(requestedOn, DELETION_WINDOW_DAYS)}`, (current) => ({
    ...current,
    deletionRequest: { requestedOn, dueBy: addDays(requestedOn, DELETION_WINDOW_DAYS) },
  }))
}
