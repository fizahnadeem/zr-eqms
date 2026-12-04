// Client-side mock store. Holds all mutable demo state and persists it to localStorage
// so create, edit, delete and approve actions survive reloads. Replace with API calls later.
'use client'

import { useSyncExternalStore } from 'react'
import type { AuditAction, AuditEntry } from '@/features/admin/types'
import { nowIso } from '@/lib/clock'
import { STORE_STORAGE_KEY } from '@/lib/constants'
import { seedState, type EqmsState } from './seed'

type Listener = () => void

const listeners = new Set<Listener>()
let state: EqmsState = seedState
let hydrated = false
let auditCounter = 0

function hydrate() {
  if (hydrated || typeof window === 'undefined') return
  hydrated = true
  try {
    const raw = window.localStorage.getItem(STORE_STORAGE_KEY)
    if (raw) state = { ...seedState, ...(JSON.parse(raw) as Partial<EqmsState>) }
  } catch {
    // Corrupt storage falls back to seed data.
    state = seedState
  }
}

function persist() {
  try {
    window.localStorage.setItem(STORE_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Storage may be full or disabled; the in-memory state still works.
  }
}

function emit() {
  listeners.forEach((listener) => listener())
}

export function updateState(update: (current: EqmsState) => EqmsState) {
  hydrate()
  state = update(state)
  persist()
  emit()
}

/** Updates state and appends one audit entry in the same step, so no change goes unaudited. */
export function updateAudited(action: AuditAction, target: string, update: (current: EqmsState) => EqmsState) {
  updateState((current) => {
    const next = update(current)
    auditCounter += 1
    const entry: AuditEntry = {
      id: `aud-local-${Date.now()}-${auditCounter}`,
      at: nowIso(),
      // Demo mode has no real person behind the role switcher.
      actor: `Demo user (${current.role})`,
      action,
      target,
    }
    return { ...next, auditLog: [entry, ...next.auditLog] }
  })
}

/** Restores the seed data. Used by the demo reset control and by tests. */
export function resetState() {
  hydrate()
  state = seedState
  persist()
  emit()
}

function subscribe(listener: Listener) {
  hydrate()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// Selectors must return stored references (not new objects) to avoid render loops.
export function useEqmsStore<T>(selector: (current: EqmsState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(seedState),
  )
}
