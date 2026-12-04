'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Kpi, KpiValueInput } from '@/features/kpis/types'
import { useI18n } from '@/lib/i18n/i18n-context'

/** KPI-1: record the value for a period. The same period again replaces its value (the API audits both). */
export function KpiValueForm({ kpi, onRecord }: { kpi: Kpi; onRecord: (input: KpiValueInput) => Promise<void> }) {
  const { dict } = useI18n()
  const copy = dict.kpis.record
  const [period, setPeriod] = useState('')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<{ period?: string; value?: string }>({})
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const number = Number(value)
    const next = { period: period.trim() ? undefined : copy.periodRequired, value: value.trim() && Number.isFinite(number) ? undefined : copy.valueRequired }
    setErrors(next)
    if (next.period || next.value) return
    setBusy(true)
    try {
      await onRecord({ period: period.trim(), value: number, note: note.trim() })
      toast.success(copy.recorded)
      setPeriod('')
      setValue('')
      setNote('')
    } catch {
      toast.error(copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 rounded-xl border border-border p-4">
      <h4 className="text-base font-medium">{copy.title}</h4>
      <p className="text-sm text-muted-foreground">{copy.description}</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <FormField id={`kpi-period-${kpi.id}`} label={copy.period} hint={copy.periodHint} error={errors.period}>
          <Input id={`kpi-period-${kpi.id}`} value={period} list={`kpi-periods-${kpi.id}`} onChange={(event) => setPeriod(event.target.value)} />
        </FormField>
        <FormField id={`kpi-value-${kpi.id}`} label={copy.value} error={errors.value}>
          <Input id={`kpi-value-${kpi.id}`} type="number" step="any" inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} />
        </FormField>
      </div>
      <datalist id={`kpi-periods-${kpi.id}`}>
        {kpi.values.map((point) => (
          <option key={point.period} value={point.period} />
        ))}
      </datalist>
      <FormField id={`kpi-note-${kpi.id}`} label={copy.note}>
        <Input id={`kpi-note-${kpi.id}`} value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
      </FormField>
      <Button type="submit" disabled={busy}>{busy ? copy.saving : copy.submit}</Button>
    </form>
  )
}
