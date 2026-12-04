'use client'

import type { RoleId } from '@/lib/permissions'
import { updateState } from '../eqms-store'

export function setRole(role: RoleId) {
  updateState((current) => ({ ...current, role }))
}

export function markNotificationsRead() {
  updateState((current) => ({ ...current, notificationsRead: true }))
}
