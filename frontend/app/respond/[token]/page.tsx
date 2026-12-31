import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { RateLimitedState } from '@/components/shared/rate-limited-state'
import { PublicResponseForm } from '@/features/surveys/components/public-response-form'
import type { PublicSurvey } from '@/features/surveys/types'
import { type PublicRead, readPublic } from '@/lib/api/forwarding'
import { apiFetch } from '@/lib/api/server-client'
import { getServerDictionary } from '@/lib/i18n/server'

export const metadata: Metadata = {
  title: 'Survey response',
  robots: { index: false, follow: false },
}

/**
 * SUR-1 public link. A draft, unknown token or unreachable API is "not found": nothing reveals which. apiFetch
 * forwards the respondent's address; if the API ever answers 429, the page says "try again later".
 */
async function getPublicSurvey(token: string): Promise<PublicRead<PublicSurvey>> {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(token)) return { kind: 'missing' }
  try {
    return await readPublic<PublicSurvey>(await apiFetch(`/v1/public/surveys/${token}`))
  } catch {
    return { kind: 'missing' }
  }
}

export default async function RespondPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const read = await getPublicSurvey(token)
  if (read.kind === 'rateLimited') {
    const { dict } = await getServerDictionary()
    return <RateLimitedState dict={dict} retryHref={`/respond/${token}`} />
  }
  if (read.kind === 'missing') notFound()
  return <PublicResponseForm survey={read.value} />
}
