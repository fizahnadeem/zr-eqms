import type { Metadata } from 'next'
import { BrandMark } from '@/components/shared/brand-mark'
import { PlatformSignInForm } from '@/features/platform/components/platform-sign-in-form'
import { getServerDictionary } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary()
  return { title: `${dict.platform.signIn.title} · ${dict.platform.name}`, robots: { index: false, follow: false } }
}

export default async function PlatformSignInPage() {
  const { dict } = await getServerDictionary()
  const copy = dict.platform.signIn
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <p className="flex items-center justify-center gap-2 font-semibold lowercase tracking-tight">
          <BrandMark className="size-7" />
          {dict.platform.name}
        </p>
        <div className="space-y-6 rounded-lg border border-border bg-card p-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
          </div>
          <PlatformSignInForm />
        </div>
      </div>
    </main>
  )
}
