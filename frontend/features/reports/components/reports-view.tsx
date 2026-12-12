'use client'

import { Download, Play, Plus, Save, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useSession } from '@/features/auth/session-context'
import {
  OPS,
  newFilter,
  readyDefinition,
  startDefinition,
  type Cell,
  type ColumnInfo,
  type DatasetInfo,
  type FilterOp,
  type ReportDefinition,
  type ReportResult,
  type SavedReport,
} from '@/features/reports/types'
import { useReports } from '@/features/reports/use-reports'
import { ApiError } from '@/lib/api/browser-client'
import { downloadCsv } from '@/lib/csv'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

/** The report builder (GOV-1, phase 11): live records only, so nothing is shown signed out. */
export function ReportsView() {
  const { dict } = useI18n()
  const session = useSession()
  const { canReview } = usePermissions()
  if (!session) return <EmptyState title={dict.reports.signedOut.title} description={dict.reports.signedOut.description} />
  if (!canReview) return <EmptyState title={dict.reports.noRight.title} description={dict.reports.noRight.description} />
  return <LiveReports />
}

function LiveReports() {
  const { dict, format } = useI18n()
  const copy = dict.reports
  const data = useReports()
  const [definition, setDefinition] = useState<ReportDefinition | null>(null)
  const [savedId, setSavedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [result, setResult] = useState<ReportResult | null>(null)
  const [busy, setBusy] = useState<'run' | 'export' | 'save' | null>(null)
  const [error, setError] = useState<string>()

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'loading') return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  const available = data.datasets.filter((d) => d.available)
  const current = definition ?? (available[0] ? startDefinition(available[0]) : null)
  if (!current) return <EmptyState title={copy.noDatasets} />
  const info = data.datasets.find((d) => d.key === current.dataset) as DatasetInfo
  const columnOf = (key: string) => info.columns.find((c) => c.key === key) as ColumnInfo
  const label = (key: string) => (copy.columns as Record<string, string>)[key] ?? key
  const update = (change: Partial<ReportDefinition>) => {
    setDefinition({ ...current, ...change })
    setResult(null)
  }

  function pickDataset(key: string) {
    const next = data.datasets.find((d) => d.key === key)
    if (!next) return
    setDefinition(startDefinition(next))
    setSavedId(null)
    setName('')
    setResult(null)
    setError(undefined)
  }

  function load(report: SavedReport) {
    setDefinition(report.definition)
    setSavedId(report.canChange ? report.id : null)
    setName(report.name)
    setResult(null)
    setError(undefined)
  }

  async function act<T>(kind: 'run' | 'export' | 'save', action: () => Promise<T>): Promise<T | undefined> {
    if (current!.columns.length === 0) {
      setError(copy.needColumns)
      return undefined
    }
    setBusy(kind)
    setError(undefined)
    try {
      return await action()
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'report_name_taken') setError(copy.nameTaken)
      else if (failure instanceof ApiError && failure.code === 'report_invalid') setError(copy.invalid)
      else setError(copy.failed)
      return undefined
    } finally {
      setBusy(null)
    }
  }

  const run = () => act('run', async () => setResult(await data.run(readyDefinition(current))))
  const exportCsv = () =>
    act('export', async () => downloadCsv(`report-${current.dataset}.csv`, await data.exportCsv(readyDefinition(current))))
  const save = async (asNew: boolean) => {
    if (!name.trim()) return setError(copy.needName)
    const saved = await act('save', () => data.save(name.trim(), readyDefinition(current), asNew ? undefined : (savedId ?? undefined)))
    if (saved) {
      setSavedId(saved.id)
      toast.success(format(copy.saved, { name: saved.name }))
    }
  }
  async function remove(report: SavedReport) {
    try {
      await data.remove(report.id)
      if (savedId === report.id) setSavedId(null)
      toast.success(format(copy.deleted, { name: report.name }))
    } catch {
      toast.error(copy.failed)
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_18rem]">
      <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{copy.builder}</CardTitle>
            <CardDescription>{copy.builderHint}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <FormField id="report-dataset" label={copy.dataset}>
              <NativeSelect id="report-dataset" value={current.dataset} onChange={(event) => pickDataset(event.target.value)}>
                {data.datasets.map((d) => (
                  <option key={d.key} value={d.key} disabled={!d.available}>
                    {copy.datasets[d.key]}
                    {!d.available ? ` (${copy.notInPlan})` : ''}
                  </option>
                ))}
              </NativeSelect>
            </FormField>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{copy.columnsLabel}</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {info.columns.map((column) => (
                  <label key={column.key} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={current.columns.includes(column.key)}
                      onChange={(event) =>
                        update({
                          columns: event.target.checked
                            ? info.columns.filter((c) => c.key === column.key || current.columns.includes(c.key)).map((c) => c.key)
                            : current.columns.filter((c) => c !== column.key),
                        })
                      }
                    />
                    {label(column.key)}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{copy.filtersLabel}</legend>
              {current.filters.length === 0 && <p className="text-sm text-muted-foreground">{copy.noFilters}</p>}
              <ul className="space-y-2">
                {current.filters.map((filter, index) => {
                  const column = columnOf(filter.column)
                  const setFilter = (change: Partial<typeof filter>) =>
                    update({ filters: current.filters.map((f, i) => (i === index ? { ...f, ...change } : f)) })
                  return (
                    <li key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_9rem_1fr_auto]">
                      <FormField id={`filter-column-${index}`} label={copy.filterColumn}>
                        <NativeSelect
                          id={`filter-column-${index}`}
                          value={filter.column}
                          onChange={(event) => setFilter(newFilter(columnOf(event.target.value)))}
                        >
                          {info.columns.map((c) => (
                            <option key={c.key} value={c.key}>{label(c.key)}</option>
                          ))}
                        </NativeSelect>
                      </FormField>
                      <FormField id={`filter-op-${index}`} label={copy.filterOp}>
                        <NativeSelect id={`filter-op-${index}`} value={filter.op} onChange={(event) => setFilter({ op: event.target.value as FilterOp })}>
                          {OPS[column.type].map((op) => (
                            <option key={op} value={op}>{copy.ops[op]}</option>
                          ))}
                        </NativeSelect>
                      </FormField>
                      <FormField id={`filter-value-${index}`} label={copy.filterValue}>
                        {column.type === 'enum' || column.type === 'bool' ? (
                          <NativeSelect id={`filter-value-${index}`} value={filter.value} onChange={(event) => setFilter({ value: event.target.value })}>
                            {(column.type === 'bool' ? ['true', 'false'] : column.options).map((option) => (
                              <option key={option} value={option}>{(copy.values as Record<string, string>)[option] ?? option}</option>
                            ))}
                          </NativeSelect>
                        ) : (
                          <Input
                            id={`filter-value-${index}`}
                            type={column.type === 'date' ? 'date' : column.type === 'number' ? 'number' : 'text'}
                            value={filter.value}
                            maxLength={200}
                            onChange={(event) => setFilter({ value: event.target.value })}
                          />
                        )}
                      </FormField>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={copy.removeFilter}
                        onClick={() => update({ filters: current.filters.filter((_, i) => i !== index) })}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </li>
                  )
                })}
              </ul>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={current.filters.length >= 10}
                onClick={() => update({ filters: [...current.filters, newFilter(info.columns[0])] })}
              >
                <Plus aria-hidden="true" />
                {copy.addFilter}
              </Button>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-3">
              <FormField id="report-group" label={copy.groupBy}>
                <NativeSelect id="report-group" value={current.groupBy ?? ''} onChange={(event) => update({ groupBy: event.target.value || null })}>
                  <option value="">{copy.none}</option>
                  {info.columns.filter((c) => c.type !== 'number').map((c) => (
                    <option key={c.key} value={c.key}>{label(c.key)}</option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="report-sort" label={copy.sortBy}>
                <NativeSelect id="report-sort" value={current.sortBy ?? ''} onChange={(event) => update({ sortBy: event.target.value || null })}>
                  <option value="">{copy.none}</option>
                  {info.columns.map((c) => (
                    <option key={c.key} value={c.key}>{label(c.key)}</option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="report-direction" label={copy.direction}>
                <NativeSelect
                  id="report-direction"
                  value={current.sortDesc ? 'desc' : 'asc'}
                  disabled={!current.sortBy}
                  onChange={(event) => update({ sortDesc: event.target.value === 'desc' })}
                >
                  <option value="asc">{copy.ascending}</option>
                  <option value="desc">{copy.descending}</option>
                </NativeSelect>
              </FormField>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <Button type="button" disabled={busy !== null} onClick={() => void run()}>
                <Play aria-hidden="true" className="rtl:-scale-x-100" />
                {busy === 'run' ? copy.running : copy.run}
              </Button>
              <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void exportCsv()}>
                <Download aria-hidden="true" />
                {copy.export}
              </Button>
            </div>
            <div className="flex flex-wrap items-end gap-2 border-t border-border pt-4">
              <FormField id="report-name" label={copy.name} className="min-w-56 flex-1">
                <Input id="report-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
              </FormField>
              <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void save(false)}>
                <Save aria-hidden="true" />
                {savedId ? copy.saveChanges : copy.save}
              </Button>
              {savedId && (
                <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => void save(true)}>
                  {copy.saveAsNew}
                </Button>
              )}
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>
        {result && <ResultTable result={result} label={label} />}
      </div>

      <aside aria-labelledby="saved-reports" className="space-y-3">
        <h2 id="saved-reports" className="font-medium">{copy.savedTitle}</h2>
        {data.saved.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noSaved}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.saved.map((report) => (
              <li key={report.id} className="flex items-start justify-between gap-2 px-3 py-2.5">
                <button type="button" className="min-w-0 text-start" onClick={() => load(report)}>
                  <span className="block text-sm font-medium text-brand underline-offset-4 hover:underline" dir="auto">{report.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {copy.datasets[report.definition.dataset]} · {report.createdBy}
                  </span>
                </button>
                {report.canChange && (
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={format(copy.deleteNamed, { name: report.name })} onClick={() => void remove(report)}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  )
}

function ResultTable({ result, label }: { result: ReportResult; label: (key: string) => string }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.reports
  const show = (value: Cell, key: string): string => {
    if (value === null || value === '') return '—'
    if (typeof value === 'boolean') return value ? copy.values.true : copy.values.false
    if (typeof value === 'number') return value.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')
    if (/On$/.test(key) && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value, locale)
    return (copy.values as Record<string, string>)[value] ?? value
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.resultTitle}</CardTitle>
        <CardDescription>
          {format(copy.total, { count: result.total })}
          {result.truncated && ` ${format(copy.truncated, { count: result.rows.length })}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {result.groups && (
          <ul aria-label={copy.groupsLabel} className="flex flex-wrap gap-2">
            {result.groups.map((group) => (
              <li key={String(group.value)} className="rounded-md border border-border px-2.5 py-1 text-sm">
                {show(group.value, '')}: <span className="font-medium tabular-nums">{group.count.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')}</span>
              </li>
            ))}
          </ul>
        )}
        {result.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noRows}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="bg-muted/50 text-muted-foreground">
                <tr>
                  {result.columns.map((key) => (
                    <th key={key} scope="col" className="p-2.5 text-start font-medium">{label(key)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j} dir="auto" className="p-2.5">{show(cell, result.columns[j])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
