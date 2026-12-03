'use client'

import { BarChart } from '@/components/charts/bar-chart'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { ProgramScore } from '@/features/dashboard/types'
import { useI18n } from '@/lib/i18n/i18n-context'

export function ProgramComparisonCard({ programs, target }: { programs: ProgramScore[]; target: number }) {
  const { dict, format } = useI18n()
  const copy = dict.dashboard.comparison
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <BarChart
          orientation="horizontal"
          data={programs.map((item) => ({ key: item.program, label: item.program, value: item.attainment }))}
          target={target}
          targetLabel={format(dict.dashboard.trend.targetLine, { value: target })}
          caption={copy.title}
          categoryHeader={dict.common.program}
          valueHeader={copy.attainment}
        />
      </CardContent>
    </Card>
  )
}
