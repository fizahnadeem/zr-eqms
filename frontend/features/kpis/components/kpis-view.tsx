'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useSession } from '@/features/auth/session-context'
import type { Kpi } from '@/features/kpis/types'
import { useKpis } from '@/features/kpis/use-kpis'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { KpiFormDialog } from './kpi-form-dialog'
import { KpiLibrary } from './kpi-library'
import { KpiTrends } from './kpi-trends'

/** KPIs come only from the university's records (phase 8); without a session there is nothing to show. */
export function KpisView() {
  const { dict } = useI18n()
  const session = useSession()
  if (!session) return <EmptyState title={dict.kpis.signedOut.title} description={dict.kpis.signedOut.description} />
  return <LiveKpis />
}

function LiveKpis() {
  const { dict, format } = useI18n()
  const copy = dict.kpis
  const { canEdit, canAdminister } = usePermissions()
  const [showRetired, setShowRetired] = useState(false)
  const data = useKpis(false, showRetired)
  const [tab, setTab] = useState('library')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Kpi | null>(null)
  const active = data.kpis.filter((kpi) => !kpi.retiredAt)

  async function setRetired(kpi: Kpi, retired: boolean) {
    try {
      await data.setRetired(kpi.id, retired)
      toast.success(format(retired ? copy.manage.retiredToast : copy.manage.restoredToast, { code: kpi.code }))
    } catch {
      toast.error(copy.manage.failed)
    }
  }

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'loading') return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  return (
    <div className="space-y-4">
      {!canEdit && <ReadOnlyNotice />}
      {canAdminister && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button type="button" onClick={() => setAdding(true)}>
            {copy.addKpi}
          </Button>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={showRetired} onChange={(event) => setShowRetired(event.target.checked)} />
            {copy.manage.showRetired}
          </label>
        </div>
      )}
      {data.kpis.length === 0 ? (
        <EmptyState title={copy.empty.title} description={canAdminister ? copy.empty.description : copy.empty.readOnly} />
      ) : (
        <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
          <TabsList variant="line" className="flex-wrap">
            <TabsTrigger value="library">{copy.tabs.library}</TabsTrigger>
            <TabsTrigger value="trends">{copy.tabs.trends}</TabsTrigger>
          </TabsList>
          <TabsContent value="library" className="pt-4">
            <KpiLibrary
              kpis={data.kpis}
              onEdit={canAdminister ? setEditing : undefined}
              onSetRetired={canAdminister ? (kpi, retired) => void setRetired(kpi, retired) : undefined}
              onOpen={(id) => {
                setSelectedId(id)
                setTab('trends')
              }}
            />
          </TabsContent>
          <TabsContent value="trends" className="pt-4">
            <KpiTrends kpis={active} selectedId={selectedId} onSelect={setSelectedId} canEdit={canEdit} onRecord={data.recordValue} />
          </TabsContent>
        </Tabs>
      )}
      {editing && <KpiFormDialog kpi={editing} onOpenChange={(open) => !open && setEditing(null)} onUpdate={data.update} />}
      {adding && (
        <KpiFormDialog
          onOpenChange={setAdding}
          onCreate={async (input) => {
            const kpi = await data.create(input)
            setSelectedId(kpi.id)
            return kpi
          }}
        />
      )}
    </div>
  )
}
