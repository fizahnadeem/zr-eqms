'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { Kpi, KpiCategory, KpiDirection, KpiFrequency, KpiInput, KpiOwnerRole, KpiUnit } from '@/features/kpis/types'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const CATEGORIES: KpiCategory[] = ['teaching', 'research', 'students', 'governance']
const UNITS: KpiUnit[] = ['percent', 'number', 'ratio']
const DIRECTIONS: KpiDirection[] = ['higher', 'lower']
const FREQUENCIES: KpiFrequency[] = ['monthly', 'termly', 'annual']
const OWNERS: KpiOwnerRole[] = ['qaDirector', 'dean', 'programCoordinator', 'faculty', 'universityAdmin']

/** KPI-1: add an indicator to the library (Administer right). */
export function KpiFormDialog({ onCreate, onOpenChange }: { onCreate: (input: KpiInput) => Promise<Kpi>; onOpenChange: (open: boolean) => void }) {
  const { dict, format } = useI18n()
  const copy = dict.kpis.form
  const [input, setInput] = useState<Omit<KpiInput, 'target'> & { target: string }>({
    code: '',
    name: '',
    category: 'teaching',
    unit: 'percent',
    direction: 'higher',
    target: '',
    frequency: 'termly',
    ownerRole: 'qaDirector',
  })
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  function set<K extends keyof typeof input>(key: K, value: (typeof input)[K]) {
    setInput((current) => ({ ...current, [key]: value }))
    setError(undefined)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = Number(input.target)
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/.test(input.code) || !input.name.trim() || !input.target.trim() || !Number.isFinite(target)) {
      return setError(copy.incomplete)
    }
    setBusy(true)
    try {
      const kpi = await onCreate({ ...input, name: input.name.trim(), target })
      toast.success(format(copy.created, { code: kpi.code }))
      onOpenChange(false)
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'kpi_exists' ? copy.exists : copy.failed)
      setBusy(false)
    }
  }

  const select = <K extends 'category' | 'unit' | 'direction' | 'frequency' | 'ownerRole'>(key: K, options: readonly string[], labels: Record<string, string>) => (
    <FormField id={`kpi-${key}`} label={copy[key]}>
      <NativeSelect id={`kpi-${key}`} value={input[key]} onChange={(event) => set(key, event.target.value as (typeof input)[K])}>
        {options.map((option) => (
          <option key={option} value={option}>{labels[option]}</option>
        ))}
      </NativeSelect>
    </FormField>
  )

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[9rem_1fr]">
            <FormField id="kpi-code" label={copy.code} hint={copy.codeHint}>
              <Input id="kpi-code" value={input.code} dir="ltr" onChange={(event) => set('code', event.target.value)} />
            </FormField>
            <FormField id="kpi-name" label={copy.name}>
              <Input id="kpi-name" value={input.name} onChange={(event) => set('name', event.target.value)} />
            </FormField>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {select('category', CATEGORIES, dict.kpis.categories)}
            {select('unit', UNITS, copy.units)}
            {select('direction', DIRECTIONS, copy.directions)}
            <FormField id="kpi-target" label={copy.target}>
              <Input id="kpi-target" type="number" step="any" inputMode="decimal" value={input.target} onChange={(event) => set('target', event.target.value)} />
            </FormField>
            {select('frequency', FREQUENCIES, dict.kpis.frequency)}
            {select('ownerRole', OWNERS, dict.shell.roles)}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{copy.cancel}</Button>
            <Button type="submit" disabled={busy}>{busy ? copy.saving : copy.submit}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
