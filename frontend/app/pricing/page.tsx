import { Check, Minus } from 'lucide-react'
import { BrandMark } from '@/components/shared/brand-mark'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PLAN_LIMITS, SUPPORT_EMAIL } from '@/lib/constants'
import { getServerDictionary } from '@/lib/i18n/server'
import { interpolate } from '@/lib/i18n/dictionaries'

const PLANS = ['basic', 'pro', 'enterprise'] as const
const FEATURES = ['ai', 'outcomes', 'quality', 'extraRegulators', 'sso'] as const

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary()
  return { title: dict.plan.pricing.title, description: dict.plan.pricing.description }
}

/** COM-1: the public plan comparison. No prices are published: every plan is quoted. */
export default async function PricingPage() {
  const { dict } = await getServerDictionary()
  const copy = dict.plan.pricing
  const mailto = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(copy.quote)}`
  const storage = (gb: number) =>
    gb >= 1000 ? interpolate(copy.tb, { count: gb / 1000 }) : interpolate(copy.gb, { count: gb })

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <p className="flex items-center gap-2 font-semibold">
            <BrandMark className="size-6" />
            {dict.shell.productName} <span className="text-muted-foreground">{dict.shell.productLabel}</span>
          </p>
          <Link href="/sign-in" className="text-sm font-medium underline-offset-4 hover:underline">
            {copy.signIn}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-10 px-4 py-12">
        <div className="max-w-3xl space-y-3">
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{copy.title}</h1>
          <p className="text-pretty text-muted-foreground">{copy.description}</p>
        </div>
        <ul className="grid gap-6 md:grid-cols-3">
          {PLANS.map((code) => {
            const plan = PLAN_LIMITS[code]
            const included = new Set<string>(plan.features)
            return (
              <li key={code}>
                <Card className="h-full" data-testid={`plan-${code}`}>
                  <CardHeader>
                    <CardTitle>
                      <h2 className="text-xl">{dict.plan.names[code]}</h2>
                    </CardTitle>
                    <CardDescription>{copy.taglines[code]}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5 text-sm">
                    <dl className="grid grid-cols-2 gap-2 tabular-nums">
                      <dt className="text-muted-foreground">{copy.users}</dt>
                      <dd className="font-medium">{plan.maxUsers ?? copy.unlimited}</dd>
                      <dt className="text-muted-foreground">{copy.storage}</dt>
                      <dd className="font-medium">{storage(plan.storageGb)}</dd>
                    </dl>
                    <ul className="space-y-2">
                      {FEATURES.map((feature) => {
                        const has = included.has(feature)
                        const Icon = has ? Check : Minus
                        return (
                          <li key={feature} className={has ? 'flex gap-2' : 'flex gap-2 text-muted-foreground'}>
                            <Icon aria-hidden="true" className={has ? 'mt-0.5 size-4 shrink-0 text-brand' : 'mt-0.5 size-4 shrink-0'} />
                            <span>
                              <span className="sr-only">{has ? dict.plan.admin.included : dict.plan.admin.notIncluded}: </span>
                              {dict.plan.features[feature]}
                              {feature === 'sso' && has && ` (${copy.soon})`}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                    <a
                      href={mailto}
                      className="inline-flex h-9 w-full items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {copy.quote}
                    </a>
                  </CardContent>
                </Card>
              </li>
            )
          })}
        </ul>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{copy.everyPlan}</h2>
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            {copy.everyPlanItems.map((item) => (
              <li key={item} className="flex gap-2">
                <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand" />
                {item}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">{interpolate(copy.contact, { email: SUPPORT_EMAIL })}</p>
        </section>
      </main>
    </div>
  )
}
