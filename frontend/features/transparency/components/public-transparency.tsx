import { Mail } from 'lucide-react'
import type { PublicTransparency } from '@/features/governance/types'
import { formatDate } from '@/lib/format'
import { interpolate } from '@/lib/i18n/dictionaries'
import type { Dictionary } from '@/lib/i18n/en'
import type { Locale } from '@/lib/i18n/types'

/**
 * The public page (GOV-1). It shows only approved and published policies, published committees with their chair's
 * title, and the contact email: no personal names, and no accreditation status or certification (rule 3.2.9).
 */
export function PublicTransparencyPage({ page, dict, locale }: { page: PublicTransparency; dict: Dictionary; locale: Locale }) {
  const copy = dict.transparency
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <p className="font-semibold">{page.university}</p>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-12 px-4 py-12">
        <div className="max-w-3xl space-y-3">
          <p className="text-sm font-medium text-muted-foreground">{copy.eyebrow}</p>
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            {interpolate(copy.title, { university: page.university })}
          </h1>
          <p className="text-pretty text-muted-foreground">{copy.description}</p>
        </div>

        <section aria-labelledby="public-policies" className="space-y-4">
          <div className="space-y-1">
            <h2 id="public-policies" className="text-xl font-semibold">
              {copy.policies.title}
            </h2>
            <p className="text-sm text-muted-foreground">{copy.policies.description}</p>
          </div>
          {page.policies.length === 0 ? (
            <p className="text-sm text-muted-foreground">{copy.policies.none}</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {page.policies.map((policy) => (
                <li key={policy.code} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                  <span className="font-medium">
                    <span className="tabular-nums text-muted-foreground">{policy.code}</span> {policy.title}
                  </span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {interpolate(copy.policies.version, { version: policy.version })} ·{' '}
                    {interpolate(copy.policies.approvedOn, { date: formatDate(policy.approvedOn, locale) })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="public-committees" className="space-y-4">
          <div className="space-y-1">
            <h2 id="public-committees" className="text-xl font-semibold">
              {copy.committees.title}
            </h2>
            <p className="text-sm text-muted-foreground">{copy.committees.description}</p>
          </div>
          {page.committees.length === 0 ? (
            <p className="text-sm text-muted-foreground">{copy.committees.none}</p>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2">
              {page.committees.map((committee) => (
                <li key={committee.name} className="space-y-2 rounded-lg border border-border bg-card p-5">
                  <h3 className="font-semibold">{committee.name}</h3>
                  {committee.purpose && <p className="text-sm text-muted-foreground">{committee.purpose}</p>}
                  <p className="text-sm">
                    {committee.chairTitle && `${interpolate(copy.committees.chair, { title: committee.chairTitle })} · `}
                    {interpolate(copy.committees.cadence, { cadence: copy.committees.cadenceLabels[committee.cadence] })}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="public-contact" className="space-y-3 rounded-lg border border-border bg-card p-5">
          <h2 id="public-contact" className="text-xl font-semibold">
            {copy.contact.title}
          </h2>
          <p className="text-sm text-muted-foreground">{copy.contact.description}</p>
          <a href={`mailto:${page.contact}`} className="inline-flex items-center gap-2 text-sm font-medium text-brand underline-offset-4 hover:underline">
            <Mail aria-hidden="true" className="size-4" />
            {interpolate(copy.contact.label, { email: page.contact })}
          </a>
        </section>
        <p className="text-xs text-muted-foreground">{copy.footer}</p>
      </main>
    </div>
  )
}
