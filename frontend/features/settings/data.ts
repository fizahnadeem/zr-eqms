// Profile and institution values are sample data for demonstration only.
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

export const DEFAULT_PROFILE: ProfileSettings = {
  name: 'Dana Rahman',
  email: 'dana.rahman@zircomium.edu',
  role: 'qaDirector',
}

export const DEFAULT_INSTITUTION: InstitutionSettings = {
  institutionName: 'Zircomium University',
  program: 'Computer Science',
  academicYear: '2026-2027',
  timezone: 'Asia/Riyadh',
}

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  evidenceExpiry: true,
  auditDue: true,
  earlyWarnings: false,
  weeklyDigest: true,
}

export const PROGRAM_OPTIONS = ['Computer Science', 'Electrical Engineering', 'Business Administration'] as const
export const ACADEMIC_YEAR_OPTIONS = ['2025-2026', '2026-2027'] as const
export const TIMEZONE_OPTIONS = ['Asia/Riyadh', 'Asia/Dubai', 'Europe/London'] as const
