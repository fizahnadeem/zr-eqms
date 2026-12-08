import { UniversityDetail } from '@/features/platform/components/university-detail'

export default async function PlatformUniversityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <UniversityDetail id={id} />
}
