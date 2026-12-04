import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PublicResponseForm } from '@/features/surveys/components/public-response-form'
import type { PublicSurvey } from '@/features/surveys/types'
import { apiFetch } from '@/lib/api/server-client'

export const metadata: Metadata = {
  title: 'Survey response',
  robots: { index: false, follow: false },
}

/** SUR-1 public link. A draft, unknown token or unreachable API is "not found": nothing reveals which. */
async function getPublicSurvey(token: string): Promise<PublicSurvey | null> {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(token)) return null
  try {
    const response = await apiFetch(`/v1/public/surveys/${token}`)
    return response.ok ? ((await response.json()) as PublicSurvey) : null
  } catch {
    return null
  }
}

export default async function RespondPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const survey = await getPublicSurvey(token)
  if (!survey) notFound()
  return <PublicResponseForm survey={survey} />
}
