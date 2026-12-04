import { EmptyState } from '@/components/shared/empty-state'
import type { Metadata } from 'next'
import { TransparencyContent } from '@/features/transparency/components/transparency-content'
import { getCommittees, getPolicies } from '@/lib/services/governance'
import { getServerDictionary } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary()
  return { title: dict.transparency.title, description: dict.transparency.description }
}

export default async function TransparencyPage() {
  const [{ locale, dict }, committees, policies] = await Promise.all([
    getServerDictionary(),
    getCommittees(),
    getPolicies(),
  ])

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <p className="font-semibold">
            {dict.shell.productName} <span className="text-muted-foreground">{dict.shell.productLabel}</span>
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-12 px-4 py-12">
        <div className="max-w-3xl space-y-3">
          <p className="text-sm font-medium text-muted-foreground">{dict.transparency.eyebrow}</p>
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{dict.transparency.title}</h1>
          <p className="text-pretty text-muted-foreground">{dict.transparency.description}</p>
        </div>
        {/* Published accreditation status, policies and committees come from governance (phase 10). */}
        {policies.length || committees.length ? (
          <TransparencyContent
            labels={dict.transparency}
            locale={locale}
            frameworks={[]}
            policies={policies}
            committees={committees}
          />
        ) : (
          <EmptyState title={dict.common.emptyTitle} description={dict.common.notConnected} />
        )}
      </main>
    </div>
  )
}
