'use client'

import { BarChart } from '@/components/charts/bar-chart'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { ProgramAttainment } from '@/features/dashboard/types'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Mean PLO attainment per programme, from all imported marks. Programmes without marks are listed, not drawn as 0. */
export function ProgramComparisonCard({ programs, target }: { programs: ProgramAttainment[]; target: number }) {
  const { dict, format } = useI18n()
  const copy = dict.dashboard.comparison
  const measured = programs.filter((item): item is ProgramAttainment & { attainment: number } => item.attainment !== null)
  const unmeasured = programs.filter((item) => item.attainment === null)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <BarChart
          orientation="horizontal"
          data={measured.map((item) => ({ key: item.programId, label: item.code, value: item.attainment }))}
          target={target}
          targetLabel={format(dict.dashboard.trend.targetLine, { value: target })}
          caption={copy.title}
          categoryHeader={dict.common.program}
          valueHeader={copy.attainment}
        />
        {unmeasured.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">{format(copy.noMarks, { programs: unmeasured.map((item) => item.code).join(', ') })}</p>
        )}
      </CardContent>
    </Card>
  )
}
