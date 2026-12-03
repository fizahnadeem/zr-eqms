'use client'

import type { RoleId } from '@/lib/permissions'
import { updateState } from '../eqms-store'
import type { OrgContext } from '../seed'

export function setRole(role: RoleId) {
  updateState((current) => ({ ...current, role }))
}

export function setOrg(patch: Partial<OrgContext>) {
  updateState((current) => ({ ...current, org: { ...current.org, ...patch } }))
}

export function markNotificationsRead() {
  updateState((current) => ({ ...current, notificationsRead: true }))
}
