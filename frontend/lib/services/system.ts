import { ApiUnavailableError, apiFetch } from '@/lib/api/server-client'

export type Health = 'ok' | 'unavailable'

export interface SystemHealth {
  status: 'ok' | 'degraded'
  web: 'ok'
  api: Health
  database: Health
}

interface ApiStatus {
  status: Health
  database: Health
}

/** Health of the whole stack as seen from web. Used by /api/health and the 5-minute probe (architecture 2.9). */
export async function getSystemHealth(): Promise<SystemHealth> {
  try {
    const response = await apiFetch('/v1/status')
    if (!response.ok) return { status: 'degraded', web: 'ok', api: 'unavailable', database: 'unavailable' }
    const body = (await response.json()) as ApiStatus
    const healthy = body.status === 'ok' && body.database === 'ok'
    return { status: healthy ? 'ok' : 'degraded', web: 'ok', api: 'ok', database: body.database }
  } catch (error) {
    if (error instanceof ApiUnavailableError || error instanceof SyntaxError) {
      return { status: 'degraded', web: 'ok', api: 'unavailable', database: 'unavailable' }
    }
    throw error
  }
}
