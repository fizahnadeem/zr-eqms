import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PublicResponseForm } from '@/features/surveys/components/public-response-form'
import { getSurveyByToken } from '@/lib/services/surveys'

export const metadata: Metadata = {
  title: 'Survey response',
  robots: { index: false, follow: false },
}

export default async function RespondPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const survey = await getSurveyByToken(token)
  if (!survey) notFound()
  return <PublicResponseForm survey={survey} />
}
