'use client'

import { BarChart } from '@/components/charts/bar-chart'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { TermAttainment } from '@/features/dashboard/types'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Mean PLO attainment by term across the programmes the person sees. */
export function TrendCard({ trend, target }: { trend: TermAttainment[]; target: number }) {
  const { dict, format } = useI18n()
  const copy = dict.dashboard.trend
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <BarChart
          data={trend.map((point) => ({ key: point.term, label: point.term, value: point.attainment }))}
          target={target}
          targetLabel={format(copy.targetLine, { value: target })}
          caption={copy.title}
          categoryHeader={dict.common.term}
          valueHeader={copy.average}
        />
      </CardContent>
    </Card>
  )
}
