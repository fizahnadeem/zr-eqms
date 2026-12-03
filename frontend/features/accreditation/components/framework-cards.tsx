'use client'

import Link from 'next/link'
import { ProgressBar } from '@/components/shared/progress-bar'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import type { Framework } from '@/features/accreditation/types'
import { useEffectiveCriteria } from '@/features/accreditation/use-effective-criteria'
import { readinessScore } from '@/features/accreditation/utils'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

function FrameworkCard({ framework }: { framework: Framework }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.accreditation.frameworks
  const criteria = useEffectiveCriteria(framework.criteria)
  const progress = readinessScore(criteria)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{framework.name}</CardTitle>
        <CardDescription>{format(copy.body, { body: framework.body })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {format(copy.criteria, { count: criteria.length })} ·{' '}
          {format(copy.version, { version: framework.version, date: formatDate(framework.importedOn, locale) })}
        </p>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <span>{copy.progress}</span>
            <span className="tabular-nums">{progress}%</span>
          </div>
          <ProgressBar value={progress} label={`${framework.name}: ${copy.progress}`} />
        </div>
      </CardContent>
      <CardFooter>
        <Link
          href={`/accreditation/${framework.id}`}
          aria-label={`${copy.open}: ${framework.name}`}
          className="rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {copy.open}
        </Link>
      </CardFooter>
    </Card>
  )
}

export function FrameworkCards({ frameworks }: { frameworks: Framework[] }) {
  const { dict } = useI18n()
  return (
    <section aria-label={dict.accreditation.frameworks.title} className="grid gap-4 md:grid-cols-2">
      {frameworks.map((framework) => (
        <FrameworkCard key={framework.id} framework={framework} />
      ))}
    </section>
  )
}
