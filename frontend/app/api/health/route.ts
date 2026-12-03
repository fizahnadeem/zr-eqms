import { NextResponse } from 'next/server'
import { getSystemHealth } from '@/lib/services/system'

export const dynamic = 'force-dynamic'

// Public health probe. Reports only up or down per component: no versions, hosts or error details.
export async function GET() {
  const health = await getSystemHealth()
  return NextResponse.json(health, {
    status: health.status === 'ok' ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  })
}
