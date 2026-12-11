import type { Metadata } from 'next'
import { BrandMark } from '@/components/shared/brand-mark'
import { SampleNotice } from '@/components/shared/sample-notice'
import { DevSignIn } from '@/features/auth/components/dev-sign-in'
import { SignInForm } from '@/features/auth/components/sign-in-form'
import { formatDate } from '@/lib/format'
import { interpolate } from '@/lib/i18n/dictionaries'
import { getServerDictionary } from '@/lib/i18n/server'
import { isAuthRequired } from '@/lib/services/session'

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary()
  return { title: `${dict.auth.title} · zircomium EQMS`, robots: { index: false, follow: false } }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

interface SignInPageProps {
  searchParams: Promise<{ deleted?: string | string[] }>
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const { dict, locale } = await getServerDictionary()
  // Set after "Delete my data" (EVD-3): the date by which backup copies expire.
  const { deleted } = await searchParams
  const clearBy = typeof deleted === 'string' && ISO_DATE.test(deleted) ? deleted : null

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <p className="flex items-center justify-center gap-2">
          <BrandMark className="size-7" />
          <span className="font-semibold lowercase tracking-tight">{dict.shell.productName}</span>
          <span className="rounded-sm border border-border px-1.5 py-px font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
            {dict.shell.productLabel}
          </span>
        </p>
        {clearBy ? (
          <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            {interpolate(dict.auth.deleted, { date: formatDate(clearBy, locale) })}
          </p>
        ) : null}
        <div className="space-y-6 rounded-lg border border-border bg-card p-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">{dict.auth.title}</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{dict.auth.description}</p>
          </div>
          <SignInForm demoAvailable={!isAuthRequired()} />
          {isAuthRequired() && <DevSignIn />}
        </div>
        <SampleNotice>{dict.auth.sampleNotice}</SampleNotice>
      </div>
    </main>
  )
}
