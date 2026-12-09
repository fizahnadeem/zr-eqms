// Settings shapes, defaults and choices. No person or institution is invented here: names and email come from
// the signed-in session (features/auth/session-context.tsx), and are empty in demo mode.
import type { RoleId } from '@/lib/permissions'

export interface ProfileSettings {
  name: string
  email: string
  role: RoleId
}

export interface InstitutionSettings {
  institutionName: string
  program: string
  academicYear: string
  timezone: string
}

export interface NotificationSettings {
  evidenceExpiry: boolean
  auditDue: boolean
  earlyWarnings: boolean
  weeklyDigest: boolean
}

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  evidenceExpiry: true,
  auditDue: true,
  earlyWarnings: false,
  weeklyDigest: true,
}

/** Choices saved for emails that do not exist yet (phase 11): the screen says so. */
export const NOT_SENT_YET: ReadonlySet<keyof NotificationSettings> = new Set(['earlyWarnings', 'weeklyDigest'])

export const ACADEMIC_YEAR_OPTIONS = ['2025-2026', '2026-2027'] as const
export const TIMEZONE_OPTIONS = ['Asia/Riyadh', 'Asia/Dubai', 'Asia/Qatar', 'Asia/Karachi', 'Europe/London'] as const
