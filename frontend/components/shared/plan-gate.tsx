'use client'

import { Lock } from 'lucide-react'
import Link from 'next/link'
import type { PlanFeature } from '@/features/auth/types'
import { usePlan } from '@/features/auth/use-plan'
import { SUPPORT_EMAIL } from '@/lib/constants'
import { useI18n } from '@/lib/i18n/i18n-context'

/**
 * Shows the module when the university's plan includes it; otherwise says which plans do and how to change. A null
 * feature means every plan (see GOVERNANCE_FEATURE in lib/constants.ts).
 */
export function PlanGate({ feature, children }: { feature: PlanFeature | null; children: React.ReactNode }) {
  const { dict, format } = useI18n()
  const { plan, has } = usePlan()
  if (feature === null || has(feature)) return <>{children}</>
  const copy = dict.plan.gate
  const [before, after = ''] = copy.contact.split('{email}')

  return (
    <div data-testid="plan-gate" className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border px-6 py-12 text-center">
      <Lock aria-hidden="true" className="size-5 text-muted-foreground" />
      <h2 className="font-medium">{copy.title}</h2>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
        {format(copy.body, { plan: plan ? dict.plan.names[plan] : '', feature: dict.plan.features[feature] })}
      </p>
      <p className="text-sm text-muted-foreground">
        {before}
        <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium text-brand underline-offset-4 hover:underline">
          {SUPPORT_EMAIL}
        </a>
        {after}
      </p>
      <Link href="/pricing" className="text-sm font-medium text-brand underline-offset-4 hover:underline">
        {copy.compare}
      </Link>
    </div>
  )
}
