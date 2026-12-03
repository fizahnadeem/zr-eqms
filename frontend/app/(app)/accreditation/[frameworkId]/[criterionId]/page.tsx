import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/shared/page-header'
import { SampleNotice } from '@/components/shared/sample-notice'
import { CriterionReview } from '@/features/accreditation/components/criterion-review'
import { LiveCriterionReview } from '@/features/accreditation/components/live-criterion-review'
import { isLiveId } from '@/features/accreditation/live-utils'
import { getServerDictionary } from '@/lib/i18n/server'
import { getFramework } from '@/lib/services/accreditation'
import { getSession } from '@/lib/services/session'

export default async function CriterionReviewPage({
  params,
}: {
  params: Promise<{ frameworkId: string; criterionId: string }>
}) {
  const { frameworkId, criterionId } = await params
  const [{ dict }, framework] = await Promise.all([getServerDictionary(), getFramework(frameworkId)])
  const criterion = framework?.criteria.find((item) => item.id === decodeURIComponent(criterionId))
  if (!framework && isLiveId(frameworkId) && isLiveId(criterionId) && (await getSession())) {
    return <LiveCriterionReview criterionId={criterionId} />
  }
  if (!framework || !criterion) notFound()

  return (
    <div className="space-y-6">
      <PageHeader title={`${criterion.id} · ${criterion.title}`} description={`${framework.name} · ${criterion.standard}`} />
      <SampleNotice>{dict.accreditation.detail.sampleNotice}</SampleNotice>
      <CriterionReview framework={framework} criterion={criterion} />
    </div>
  )
}
