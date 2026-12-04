import { notFound } from 'next/navigation'
import { LiveFrameworkDetail } from '@/features/accreditation/components/live-framework-detail'
import { isLiveId } from '@/features/accreditation/live-utils'
import { getSession } from '@/lib/services/session'

/** An imported framework (a UUID), loaded on the client from the live records. It has its own header. */
export default async function AccreditationFrameworkPage({ params }: { params: Promise<{ frameworkId: string }> }) {
  const { frameworkId } = await params
  if (!isLiveId(frameworkId) || !(await getSession())) notFound()
  return <LiveFrameworkDetail frameworkId={frameworkId} />
}
