// Single sign-on (AUTH-3, phase 10). Matches api/app/schemas/sso.py.

export type SsoProvider = 'entra' | 'google' | 'oidc'
export type SsoMode = 'off' | 'optional' | 'required'

/** POST /auth/sso/discover. Decided by the email's domain only, never by whether the address is invited. */
export interface DiscoverResult {
  sso: { mode: 'optional' | 'required'; startUrl: string } | null
}

/** The console's view (GET /platform/universities/{id}/sso). The client secret is never returned. */
export interface SsoConfig {
  provider: SsoProvider
  tenant: string | null
  hostedDomain: string | null
  issuer: string
  clientId: string
  secretSet: boolean
  secretSetAt: string | null
  secretExpiresOn: string | null
  secretExpiring: boolean
  domains: string[]
  endpointHosts: string[]
  redirectUri: string
  mode: SsoMode
  lastSuccessAt: string | null
  planAllows: boolean
  updatedBy: string
  updatedAt: string
}

/** PUT body. A blank secret keeps the stored one. */
export interface SsoConfigInput {
  provider: SsoProvider
  tenant: string | null
  hostedDomain: string | null
  issuer: string | null
  clientId: string
  clientSecret: string | null
  secretExpiresOn: string | null
  domains: string[]
}

/** GET /sso: what a university's administrators see, read-only. */
export interface SsoState {
  configured: boolean
  provider: SsoProvider | null
  mode: SsoMode
  domains: string[]
  lastSuccessAt: string | null
  supportEmail: string
}

/** The reasons the refusal page may show; everything about an account is "generic". */
export const SSO_REFUSAL_REASONS = ['unverified', 'expired', 'busy', 'unavailable', 'generic'] as const
export type SsoRefusalReason = (typeof SSO_REFUSAL_REASONS)[number]

export function refusalReason(value: unknown): SsoRefusalReason {
  return SSO_REFUSAL_REASONS.includes(value as SsoRefusalReason) ? (value as SsoRefusalReason) : 'generic'
}
