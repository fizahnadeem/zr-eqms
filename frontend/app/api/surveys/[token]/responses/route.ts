import { NextResponse } from 'next/server'
import { buildAnswersSchema } from '@/features/surveys/schema'
import { getSurveyByToken } from '@/lib/services/surveys'

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const survey = await getSurveyByToken(token)
  if (!survey || survey.status !== 'open') {
    return NextResponse.json({ error: 'survey_unavailable' }, { status: 404 })
  }

  const payload = (await request.json().catch(() => null)) as { answers?: unknown } | null
  const result = buildAnswersSchema(survey).safeParse(payload?.answers)
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.'))
    return NextResponse.json({ error: 'invalid_answers', fields }, { status: 422 })
  }

  // Storage is not connected yet: the validated answers are accepted but not persisted.
  return NextResponse.json({ received: true }, { status: 201 })
}
