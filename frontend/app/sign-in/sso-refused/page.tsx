import type { Metadata } from 'next'
import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { refusalReason } from '@/features/sso/types'
import { getServerDictionary } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary()
  return { title: `${dict.auth.refusedTitle} · zircomium EQMS`, robots: { index: false, follow: false } }
}

interface SsoRefusedPageProps {
  searchParams: Promise<{ reason?: string | string[] }>
}

/** AUTH-3: where a refused university sign-in lands. The reason is one of five short words, never account details. */
export default async function SsoRefusedPage({ searchParams }: SsoRefusedPageProps) {
  const { dict } = await getServerDictionary()
  const reason = refusalReason((await searchParams).reason)

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm space-y-6 rounded-lg border border-border bg-card p-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">{dict.auth.refusedTitle}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground" data-reason={reason}>
            {dict.auth.refused[reason]}
          </p>
        </div>
        <Link href="/sign-in" className={buttonVariants({ variant: 'outline' })}>
          {dict.auth.refusedBack}
        </Link>
      </div>
    </main>
  )
}
