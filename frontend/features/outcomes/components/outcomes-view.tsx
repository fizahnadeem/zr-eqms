'use client'

import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AttainmentHeatmap } from '@/features/outcomes/components/attainment-heatmap'
import { MappingMatrix } from '@/features/outcomes/components/mapping-matrix'
import { MarksImport } from '@/features/outcomes/components/marks-import'
import { CloTable, PeoTable, PloTable } from '@/features/outcomes/components/outcome-tables'
import type { MarkRow } from '@/features/outcomes/types'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { recordMarksImport, setContribution } from '@/lib/store/actions'
import type { OutcomesData } from '@/lib/services/outcomes'
import { useEqmsStore } from '@/lib/store/eqms-store'

export function OutcomesView({ data }: { data: OutcomesData }) {
  const { dict } = useI18n()
  const tabs = dict.outcomes.tabs
  const { canEdit } = usePermissions()
  const clos = useEqmsStore((state) => state.clos)
  const imports = useEqmsStore((state) => state.marksImports)

  function handleMarksImport(rows: MarkRow[]) {
    recordMarksImport(rows.length)
  }

  return (
    <div className="space-y-4">
    {!canEdit && <ReadOnlyNotice />}
    <Tabs defaultValue="peo">
      <TabsList variant="line" className="flex-wrap">
        <TabsTrigger value="peo">{tabs.peo}</TabsTrigger>
        <TabsTrigger value="plo">{tabs.plo}</TabsTrigger>
        <TabsTrigger value="clo">{tabs.clo}</TabsTrigger>
        <TabsTrigger value="mapping">{tabs.mapping}</TabsTrigger>
        <TabsTrigger value="attainment">{tabs.attainment}</TabsTrigger>
        <TabsTrigger value="marks">{tabs.marks}</TabsTrigger>
      </TabsList>
      <TabsContent value="peo" className="pt-4">
        <PeoTable peos={data.peos} />
      </TabsContent>
      <TabsContent value="plo" className="pt-4">
        <PloTable plos={data.plos} />
      </TabsContent>
      <TabsContent value="clo" className="pt-4">
        <CloTable clos={clos} />
      </TabsContent>
      <TabsContent value="mapping" className="pt-4">
        <MappingMatrix clos={clos} plos={data.plos} disabled={!canEdit} onChange={setContribution} />
      </TabsContent>
      <TabsContent value="attainment" className="pt-4">
        <AttainmentHeatmap courses={data.courseAttainment} plos={data.plos} trend={data.trend} />
      </TabsContent>
      <TabsContent value="marks" className="pt-4">
        <MarksImport imports={imports} disabled={!canEdit} onImport={handleMarksImport} />
      </TabsContent>
    </Tabs>
    </div>
  )
}
