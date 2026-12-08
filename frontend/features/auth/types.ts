import type { RoleId } from '@/lib/permissions'

/** The signed-in user, as GET /v1/auth/me returns it (docs/API_CONTRACT.md). */
export interface SessionUser {
  userId: string
  email: string
  name: string
  role: RoleId
  universityId: string
  universityName: string
  /** The instant access ends: the earlier of the person's and the university's end (phase 9). */
  accessExpiresAt: string | null
  /** "synthetic" until the university is approved for real data (docs/features/pilot.md). */
  dataMode: 'synthetic' | 'real'
  /** The university's plan and what it unlocks (phase 10, docs/features/plans.md). */
  plan: PlanCode
  features: PlanFeature[]
}

export type PlanCode = 'basic' | 'pro' | 'enterprise'
export type PlanFeature = 'ai' | 'outcomes' | 'quality' | 'extraRegulators' | 'sso'
