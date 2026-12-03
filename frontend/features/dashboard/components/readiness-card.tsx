'use client'

import { useState } from 'react'
import { NativeSelect } from '@/components/shared/native-select'
import { ProgressBar } from '@/components/shared/progress-bar'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useEffectiveCriteria } from '@/features/accreditation/use-effective-criteria'
import { groupByStandard, readinessScore } from '@/features/accreditation/utils'
import { useI18n } from '@/lib/i18n/i18n-context'
import type { Framework } from '@/features/accreditation/types'

export function ReadinessCard({ frameworks }: { frameworks: Framework[] }) {
  const { dict, format } = useI18n()
  const [frameworkId, setFrameworkId] = useState(frameworks[0].id)
  const framework = frameworks.find((item) => item.id === frameworkId) ?? frameworks[0]
  const criteria = useEffectiveCriteria(framework.criteria)
  const score = readinessScore(criteria)
  const metCriteria = criteria.filter((criterion) => criterion.status === 'met').length
  const standards = [...groupByStandard(criteria)]

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{dict.dashboard.readiness.title}</CardTitle>
        <CardDescription>{dict.dashboard.readiness.description}</CardDescription>
        <div className="pt-2">
          <label className="sr-only" htmlFor="readiness-framework">
            {dict.dashboard.readiness.framework}
          </label>
          <NativeSelect
            id="readiness-framework"
            className="w-auto"
            value={framework.id}
            onChange={(event) => setFrameworkId(event.target.value)}
          >
            {frameworks.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-[auto_1fr]">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{dict.dashboard.readiness.score}</p>
          <p className="text-4xl font-semibold tabular-nums">{score}%</p>
          <p className="text-sm text-muted-foreground">
            {format(dict.dashboard.readiness.criteriaMet, { met: metCriteria, total: framework.criteria.length })}
          </p>
        </div>
        <div className="space-y-4">
          <h3 className="text-sm font-medium">{dict.dashboard.readiness.breakdown}</h3>
          <ul className="space-y-3">
            {standards.map(([standard, criteria]) => {
              const value = readinessScore(criteria)
              return (
                <li key={standard} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{standard}</span>
                    <span className="tabular-nums text-muted-foreground">{value}%</span>
                  </div>
                  <ProgressBar value={value} label={standard} />
                </li>
              )
            })}
          </ul>
        </div>
      </CardContent>
    </Card>
  )
}
