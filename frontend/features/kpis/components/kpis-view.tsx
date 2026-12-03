'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { KpiAsk } from '@/features/kpis/components/kpi-ask'
import { KpiBenchmarks } from '@/features/kpis/components/kpi-benchmarks'
import { KpiLibrary } from '@/features/kpis/components/kpi-library'
import { KpiTrends } from '@/features/kpis/components/kpi-trends'
import type { Kpi, KpiQuestion } from '@/features/kpis/types'
import { useI18n } from '@/lib/i18n/i18n-context'

export function KpisView({ kpis, questions }: { kpis: Kpi[]; questions: KpiQuestion[] }) {
  const { dict } = useI18n()

  return (
    <Tabs defaultValue="library">
      <TabsList variant="line" className="flex-wrap">
        <TabsTrigger value="library">{dict.kpis.tabs.library}</TabsTrigger>
        <TabsTrigger value="trends">{dict.kpis.tabs.trends}</TabsTrigger>
        <TabsTrigger value="benchmarks">{dict.kpis.tabs.benchmarks}</TabsTrigger>
        <TabsTrigger value="ask">{dict.kpis.tabs.ask}</TabsTrigger>
      </TabsList>
      <TabsContent value="library" className="pt-4">
        <KpiLibrary kpis={kpis} />
      </TabsContent>
      <TabsContent value="trends" className="pt-4">
        <KpiTrends kpis={kpis} />
      </TabsContent>
      <TabsContent value="benchmarks" className="pt-4">
        <KpiBenchmarks kpis={kpis} />
      </TabsContent>
      <TabsContent value="ask" className="pt-4">
        <KpiAsk questions={questions} />
      </TabsContent>
    </Tabs>
  )
}
