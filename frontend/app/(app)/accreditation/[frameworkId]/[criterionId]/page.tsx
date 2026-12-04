import { notFound } from 'next/navigation'
import { LiveCriterionReview } from '@/features/accreditation/components/live-criterion-review'
import { isLiveId } from '@/features/accreditation/live-utils'
import { getSession } from '@/lib/services/session'

/** The review screen for one criterion of an imported framework (AI-2, AI-3). */
export default async function CriterionReviewPage({
  params,
}: {
  params: Promise<{ frameworkId: string; criterionId: string }>
}) {
  const { frameworkId, criterionId } = await params
  if (!isLiveId(frameworkId) || !isLiveId(criterionId) || !(await getSession())) notFound()
  return <LiveCriterionReview criterionId={criterionId} />
}
