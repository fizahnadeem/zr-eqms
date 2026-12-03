import type { Metadata } from 'next'
import { VerifyLink } from '@/features/auth/components/verify-link'
import { getServerDictionary } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary()
  return { title: `${dict.auth.verifyTitle} · zircomium EQMS`, robots: { index: false, follow: false }, referrer: 'no-referrer' }
}

export default function VerifyPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-6">
        <VerifyLink />
      </div>
    </main>
  )
}
