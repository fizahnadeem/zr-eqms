import type { Metadata } from 'next'
import { PlatformVerifyForm } from '@/features/platform/components/platform-verify-form'
import { getServerDictionary } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary()
  return {
    title: `${dict.platform.verify.title} · ${dict.platform.name}`,
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  }
}

export default function PlatformVerifyPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-6">
        <PlatformVerifyForm />
      </div>
    </main>
  )
}
