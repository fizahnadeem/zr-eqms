import { RegulatorDetail } from '@/features/platform/components/regulator-detail'

export default async function PlatformRegulatorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <RegulatorDetail id={id} />
}
