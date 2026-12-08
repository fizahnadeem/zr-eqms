import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { ConsoleHeader } from '@/features/platform/components/console-header'
import { getServerDictionary } from '@/lib/i18n/server'
import { getPlatformSession } from '@/lib/services/platform-session'

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary()
  return { title: dict.platform.name, robots: { index: false, follow: false } }
}

// REG-1: every console page needs a Super Admin session (its own cookie); there is no demo mode here.
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const admin = await getPlatformSession()
  if (!admin) redirect('/platform/sign-in')

  return (
    <div className="min-h-dvh bg-background">
      <ConsoleHeader adminName={admin.name} />
      <main id="main" className="mx-auto max-w-6xl px-4 py-8">
        {children}
      </main>
    </div>
  )
}
