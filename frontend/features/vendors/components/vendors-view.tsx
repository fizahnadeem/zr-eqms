'use client'

import { Plus } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useSession } from '@/features/auth/session-context'
import { OwnerField, hasOwner, ownerBody, type OwnerValue } from '@/features/governance/components/owner-field'
import type { Person } from '@/features/governance/types'
import type { Vendor, VendorInput, VendorRisk } from '@/features/vendors/types'
import { contractTone, dueDiligenceTone, vendorRiskTone, vendorSummary } from '@/features/vendors/utils'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { CONTRACT_WARNING_DAYS, DUE_DILIGENCE_VALID_MONTHS } from '@/lib/constants'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

const RISKS: VendorRisk[] = ['low', 'medium', 'high']

/** The vendor register (GOV-1) from the university's live records; without a session there is nothing to show. */
export function VendorsView() {
  const { dict } = useI18n()
  const session = useSession()
  if (!session) return <EmptyState title={dict.vendors.signedOut.title} description={dict.vendors.signedOut.description} />
  return <LiveVendors />
}

function LiveVendors() {
  const { dict, format, locale } = useI18n()
  const copy = dict.vendors
  const { canEdit, canApprove } = usePermissions()
  const [vendors, setVendors] = useState<Vendor[] | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<Vendor | 'new' | null>(null)

  const load = useCallback(async () => {
    const [list, accounts] = await Promise.all([
      apiRequest<Vendor[]>('/governance/vendors'),
      canEdit ? apiRequest<Person[]>('/governance/people') : Promise.resolve([]),
    ])
    setVendors(list)
    setPeople(accounts)
  }, [canEdit])

  const reload = useCallback(async () => {
    setFailed(false)
    try {
      await load()
    } catch {
      setFailed(true)
    }
  }, [load])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  async function remove(vendor: Vendor) {
    try {
      await apiRequest(`/governance/vendors/${vendor.id}`, { method: 'DELETE' })
      toast.success(format(copy.removedToast, { name: vendor.name }))
      await load()
    } catch {
      toast.error(copy.failed)
    }
  }

  if (failed) return <ErrorState onRetry={() => void reload()} />
  if (!vendors) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }
  const summary = vendorSummary(vendors)
  const tiles = [
    { label: copy.summary.total, value: summary.total },
    { label: copy.summary.overdueReview, value: summary.overdueReview },
    { label: copy.summary.expiredDiligence, value: summary.expiredDiligence },
    { label: copy.summary.contractsEnding, value: summary.contractsEnding },
  ]

  return (
    <section aria-label={copy.title} className="space-y-6">
      {!canEdit && <ReadOnlyNotice />}
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-lg border border-border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{tile.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{tile.value}</dd>
          </div>
        ))}
      </dl>
      {canEdit && (
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus aria-hidden="true" className="size-4" />
          {copy.add}
        </Button>
      )}
      {vendors.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-4xl text-sm">
            <caption className="sr-only">{copy.title}</caption>
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 text-start font-medium">{copy.columns.vendor}</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">{copy.columns.risk}</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">{copy.columns.dueDiligence}</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">{copy.columns.contractEnd}</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">{copy.columns.nextReview}</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">{copy.columns.owner}</th>
                {(canEdit || canApprove) && (
                  <th scope="col" className="px-4 py-3 text-start font-medium">
                    <span className="sr-only">{copy.columns.actions}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {vendors.map((vendor) => (
                <tr key={vendor.id} className="align-top">
                  <th scope="row" className="px-4 py-3 text-start font-normal">
                    <span className="block font-medium text-foreground">{vendor.name}</span>
                    <span className="block text-muted-foreground">{vendor.service}</span>
                  </th>
                  <td className="px-4 py-3">
                    <StatusBadge tone={vendorRiskTone(vendor.risk)}>{copy.risk[vendor.risk]}</StatusBadge>
                  </td>
                  <td className="space-y-1 px-4 py-3">
                    <StatusBadge tone={dueDiligenceTone(vendor.dueDiligence)}>{copy.diligence[vendor.dueDiligence]}</StatusBadge>
                    {vendor.dueDiligenceOn && (
                      <p className="text-xs text-muted-foreground tabular-nums">{format(copy.diligenceDate, { date: formatDate(vendor.dueDiligenceOn, locale) })}</p>
                    )}
                  </td>
                  <td className="space-y-1 px-4 py-3">
                    {vendor.contractEnd && <p className="tabular-nums text-muted-foreground">{formatDate(vendor.contractEnd, locale)}</p>}
                    <StatusBadge tone={contractTone(vendor.contractState)}>{copy.contract[vendor.contractState]}</StatusBadge>
                  </td>
                  <td className="space-y-1 px-4 py-3">
                    <p className="tabular-nums text-muted-foreground">{formatDate(vendor.nextReview, locale)}</p>
                    {vendor.reviewOverdue && <StatusBadge tone="danger">{copy.reviewOverdue}</StatusBadge>}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{vendor.ownerName}</td>
                  {(canEdit || canApprove) && (
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        {canEdit && (
                          <Button size="sm" variant="outline" onClick={() => setEditing(vendor)}>
                            {copy.edit}
                          </Button>
                        )}
                        {canApprove && (
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void remove(vendor)}>
                            {copy.remove}
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <VendorDialog vendor={editing === 'new' ? null : editing} people={people} onClose={() => setEditing(null)} onChanged={load} />
      )}
    </section>
  )
}

function VendorDialog({
  vendor,
  people,
  onClose,
  onChanged,
}: {
  vendor: Vendor | null
  people: Person[]
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format } = useI18n()
  const copy = dict.vendors
  const form = copy.form
  const [values, setValues] = useState({
    name: vendor?.name ?? '',
    service: vendor?.service ?? '',
    risk: vendor?.risk ?? ('medium' as VendorRisk),
    dueDiligence: vendor && vendor.dueDiligence !== 'pending' ? ('complete' as const) : ('pending' as const),
    dueDiligenceOn: vendor?.dueDiligenceOn ?? '',
    contractEnd: vendor?.contractEnd ?? '',
    nextReview: vendor?.nextReview ?? '',
    notes: vendor?.notes ?? '',
  })
  const [owner, setOwner] = useState<OwnerValue>({ ownerId: vendor?.ownerId ?? '', ownerName: vendor?.ownerId ? '' : (vendor?.ownerName ?? '') })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!values.name.trim() || !values.service.trim() || !values.nextReview || !hasOwner(owner)) return setError(form.required)
    if (values.dueDiligence === 'complete' && !values.dueDiligenceOn) return setError(form.dateRequired)
    setError('')
    setSubmitting(true)
    const body: VendorInput = {
      ...ownerBody(owner),
      name: values.name.trim(),
      service: values.service.trim(),
      risk: values.risk,
      dueDiligence: values.dueDiligence,
      dueDiligenceOn: values.dueDiligence === 'complete' ? values.dueDiligenceOn : null,
      contractEnd: values.contractEnd || null,
      nextReview: values.nextReview,
      notes: values.notes.trim(),
    }
    try {
      if (vendor) await apiRequest(`/governance/vendors/${vendor.id}`, { method: 'PUT', body })
      else await apiRequest('/governance/vendors', { method: 'POST', body })
      toast.success(format(copy.savedToast, { name: body.name }))
      await onChanged()
      onClose()
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'vendor_exists' ? form.exists : copy.failed)
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{vendor ? format(form.titleEdit, { name: vendor.name }) : form.titleNew}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="vendor-name" label={form.name}>
              <Input id="vendor-name" maxLength={200} value={values.name} onChange={(event) => setValues((v) => ({ ...v, name: event.target.value }))} />
            </FormField>
            <FormField id="vendor-service" label={form.service}>
              <Input id="vendor-service" maxLength={200} value={values.service} onChange={(event) => setValues((v) => ({ ...v, service: event.target.value }))} />
            </FormField>
          </div>
          <OwnerField id="vendor-owner" people={people} value={owner} onChange={setOwner} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="vendor-risk" label={form.risk}>
              <NativeSelect id="vendor-risk" value={values.risk} onChange={(event) => setValues((v) => ({ ...v, risk: event.target.value as VendorRisk }))}>
                {RISKS.map((risk) => (
                  <option key={risk} value={risk}>
                    {copy.risk[risk]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="vendor-review" label={form.nextReview}>
              <Input id="vendor-review" type="date" value={values.nextReview} onChange={(event) => setValues((v) => ({ ...v, nextReview: event.target.value }))} />
            </FormField>
            <FormField id="vendor-diligence" label={form.dueDiligence}>
              <NativeSelect
                id="vendor-diligence"
                value={values.dueDiligence}
                onChange={(event) => setValues((v) => ({ ...v, dueDiligence: event.target.value as 'pending' | 'complete' }))}
              >
                <option value="pending">{copy.diligence.pending}</option>
                <option value="complete">{copy.diligence.complete}</option>
              </NativeSelect>
            </FormField>
            {values.dueDiligence === 'complete' && (
              <FormField id="vendor-diligence-on" label={form.dueDiligenceOn} hint={format(form.dueDiligenceHint, { months: DUE_DILIGENCE_VALID_MONTHS })}>
                <Input
                  id="vendor-diligence-on"
                  type="date"
                  value={values.dueDiligenceOn}
                  onChange={(event) => setValues((v) => ({ ...v, dueDiligenceOn: event.target.value }))}
                />
              </FormField>
            )}
            <FormField id="vendor-contract" label={form.contractEnd} hint={format(form.contractHint, { days: CONTRACT_WARNING_DAYS })}>
              <Input id="vendor-contract" type="date" value={values.contractEnd} onChange={(event) => setValues((v) => ({ ...v, contractEnd: event.target.value }))} />
            </FormField>
          </div>
          <FormField id="vendor-notes" label={form.notes}>
            <Textarea id="vendor-notes" rows={2} maxLength={2000} value={values.notes} onChange={(event) => setValues((v) => ({ ...v, notes: event.target.value }))} />
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {copy.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
