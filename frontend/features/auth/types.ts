import type { RoleId } from '@/lib/permissions'

/** The signed-in user, as GET /v1/auth/me returns it (docs/API_CONTRACT.md). */
export interface SessionUser {
  userId: string
  email: string
  name: string
  role: RoleId
  universityId: string
  universityName: string
  accessExpiresAt: string | null
}
