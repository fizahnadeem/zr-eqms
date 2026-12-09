'use client'

import Link from 'next/link'
import { useState } from 'react'
import { NativeSelect } from '@/components/shared/native-select'
import { ProgressBar } from '@/components/shared/progress-bar'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { FrameworkReadiness } from '@/features/dashboard/types'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Weighted readiness per framework (met 1, partly met 0.5), from the latest human decisions. */
export function ReadinessCard({ frameworks }: { frameworks: FrameworkReadiness[] }) {
  const { dict, format } = useI18n()
  const copy = dict.dashboard.readiness
  const [frameworkId, setFrameworkId] = useState(frameworks[0].frameworkId)
  const framework = frameworks.find((item) => item.frameworkId === frameworkId) ?? frameworks[0]

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
        {frameworks.length > 1 && (
          <div className="pt-2">
            <label className="sr-only" htmlFor="readiness-framework">
              {copy.framework}
            </label>
            <NativeSelect id="readiness-framework" className="w-auto" value={framework.frameworkId} onChange={(event) => setFrameworkId(event.target.value)}>
              {frameworks.map((item) => (
                <option key={item.frameworkId} value={item.frameworkId}>
                  {`${item.name} ${item.version}`}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-[auto_1fr]">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{copy.score}</p>
          <p className="text-4xl font-semibold tabular-nums">{framework.score}%</p>
          <p className="text-sm text-muted-foreground">{format(copy.criteriaMet, { met: framework.met, total: framework.total })}</p>
          {framework.awaitingReview > 0 && (
            <Link href={`/accreditation/${framework.frameworkId}`} className="text-sm font-medium text-brand underline-offset-4 hover:underline">
              {format(copy.awaitingReview, { count: framework.awaitingReview })}
            </Link>
          )}
        </div>
        <div className="space-y-3">
          <p className="text-sm font-medium">{copy.breakdown}</p>
          <ul className="space-y-3">
            {framework.standards.map((standard) => (
              <li key={standard.standard} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{standard.standard}</span>
                  <span className="text-muted-foreground tabular-nums">{standard.score}%</span>
                </div>
                <ProgressBar value={standard.score} label={`${standard.standard} ${standard.score}%`} />
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  )
}
