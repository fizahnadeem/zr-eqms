import type { Metadata } from 'next'
import { SampleNotice } from '@/components/shared/sample-notice'
import { SignInForm } from '@/features/auth/components/sign-in-form'
import { getServerDictionary } from '@/lib/i18n/server'
import { isAuthRequired } from '@/lib/services/session'

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary()
  return { title: `${dict.auth.title} · zircomium EQMS`, robots: { index: false, follow: false } }
}

export default async function SignInPage() {
  const { dict } = await getServerDictionary()

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <p className="text-center">
          <span className="font-semibold lowercase tracking-tight">{dict.shell.productName}</span>{' '}
          <span className="rounded-sm border border-border px-1.5 py-px font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
            {dict.shell.productLabel}
          </span>
        </p>
        <div className="space-y-6 rounded-lg border border-border bg-card p-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">{dict.auth.title}</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{dict.auth.description}</p>
          </div>
          <SignInForm demoAvailable={!isAuthRequired()} />
        </div>
        <SampleNotice>{dict.auth.sampleNotice}</SampleNotice>
      </div>
    </main>
  )
}
