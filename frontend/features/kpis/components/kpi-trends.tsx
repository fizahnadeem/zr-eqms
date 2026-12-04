'use client'

import { useState } from 'react'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { RaiseFindingDialog } from '@/features/audits/components/raise-finding-dialog'
import type { Kpi, KpiValueInput } from '@/features/kpis/types'
import { formatKpiValue, gapToTarget, missedTargetStatement } from '@/features/kpis/utils'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { KpiBarChart } from './kpi-bar-chart'
import { KpiStatusBadge } from './kpi-status-badge'
import { KpiValueForm } from './kpi-value-form'

interface KpiTrendsProps {
  kpis: Kpi[]
  selectedId: string | null
  onSelect: (id: string) => void
  canEdit: boolean
  onRecord: (id: string, input: KpiValueInput) => Promise<void>
}

export function KpiTrends({ kpis, selectedId, onSelect, canEdit, onRecord }: KpiTrendsProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.kpis
  const [raising, setRaising] = useState(false)
  const kpi = kpis.find((item) => item.id === selectedId) ?? kpis[0]
  if (!kpi) return <p className="text-sm text-muted-foreground">{copy.noKpis}</p>

  const met = (value: number) => (kpi.direction === 'higher' ? value >= kpi.target : value <= kpi.target)
  const gap = gapToTarget(kpi)
  const show = (value: number) => formatKpiValue(value, kpi.unit, locale)

  return (
    <div className="space-y-6">
      <FormField id="kpi-select" label={copy.selectKpi} className="max-w-sm">
        <NativeSelect id="kpi-select" value={kpi.id} onChange={(event) => onSelect(event.target.value)}>
          {kpis.map((item) => (
            <option key={item.id} value={item.id}>{`${item.code} · ${item.name}`}</option>
          ))}
        </NativeSelect>
      </FormField>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold text-balance">{kpi.name}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <KpiStatusBadge onTarget={kpi.onTarget} />
          {canEdit && kpi.onTarget === false && (
            <Button type="button" variant="outline" size="sm" onClick={() => setRaising(true)}>
              {copy.raiseFinding}
            </Button>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-card p-4 text-sm md:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">{copy.columns.latest}</dt>
          <dd className="text-lg font-semibold tabular-nums">{kpi.latest === null ? '—' : show(kpi.latest)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.columns.target}</dt>
          <dd className="text-lg tabular-nums">{`${kpi.direction === 'higher' ? '≥' : '≤'} ${show(kpi.target)}`}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.columns.gap}</dt>
          <dd className="text-lg tabular-nums">{gap === null ? '—' : `${gap > 0 ? '+' : ''}${show(gap)}`}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.owner}</dt>
          <dd className="text-lg">{dict.shell.roles[kpi.ownerRole]}</dd>
        </div>
      </dl>

      {kpi.values.length > 0 ? (
        <section aria-labelledby="kpi-trend-title" className="space-y-3">
          <h4 id="kpi-trend-title" className="text-base font-medium">{copy.trendTitle}</h4>
          <KpiBarChart
            items={kpi.values.map((point) => ({ key: point.period, label: point.period, value: point.value, display: show(point.value), met: met(point.value) }))}
            target={kpi.target}
            targetLabel={format(copy.targetLine, { target: show(kpi.target) })}
            caption={format(copy.chartCaption, { name: kpi.name, count: kpi.values.length })}
          />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.columns.period}</TableHead>
                <TableHead>{copy.columns.value}</TableHead>
                <TableHead>{copy.columns.status}</TableHead>
                <TableHead>{copy.columns.recorded}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...kpi.values].reverse().map((point) => (
                <TableRow key={point.period}>
                  <TableCell className="font-medium">{point.period}</TableCell>
                  <TableCell className="tabular-nums">{show(point.value)}</TableCell>
                  <TableCell>{met(point.value) ? copy.status.onTarget : copy.status.belowTarget}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {`${point.recordedBy} · ${formatDate(point.recordedAt.slice(0, 10), locale)}`}
                    {point.note && <span className="block text-xs">{point.note}</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">{copy.noValues}</p>
      )}

      {canEdit && <KpiValueForm key={kpi.id} kpi={kpi} onRecord={(input) => onRecord(kpi.id, input)} />}
      {raising && (
        <RaiseFindingDialog
          source="kpi"
          sourceId={kpi.id}
          sourceLabel={`${kpi.code} ${kpi.name}`}
          suggestion={missedTargetStatement(kpi, format, copy.missedTarget, locale)}
          onOpenChange={setRaising}
        />
      )}
    </div>
  )
}
