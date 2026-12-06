'use client'

import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { platformRequest } from '@/features/platform/api'
import { CURRENCIES, type Invoice, type PlatformUniversity } from '@/features/platform/types'
import { ApiError } from '@/lib/api/browser-client'
import { today } from '@/lib/clock'
import { formatDate, formatMoney } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

const TONE: Record<Invoice['status'], StatusTone> = { draft: 'neutral', sent: 'warning', paid: 'success', void: 'neutral' }
const AMOUNT = /^\d{1,9}(\.\d{1,2})?$/

interface CardProps {
  university: PlatformUniversity
  onSaved: (university: PlatformUniversity) => void
}

/** COM-1: the university's invoices. Drafts stay in the console; sending emails its administrators. */
export function InvoicesCard({ university, onSaved }: CardProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.platform.university
  const [creating, setCreating] = useState(false)
  const [paying, setPaying] = useState<Invoice | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  async function act(invoice: Invoice, action: 'send' | 'void', success: string) {
    setBusy(invoice.id)
    try {
      onSaved(await platformRequest<PlatformUniversity>(`/invoices/${invoice.id}/${action}`, { method: 'POST', body: {} }))
      toast.success(format(success, { number: invoice.number }))
    } catch (failure) {
      toast.error(failure instanceof ApiError && failure.code === 'no_billing_contact' ? copy.noContact : copy.invoiceFailed)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>
          <h2>{copy.invoicesTitle}</h2>
        </CardTitle>
        <CardDescription>{copy.invoicesDescription}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" className="size-4" />
          {copy.newInvoice}
        </Button>
        {university.invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noInvoices}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {university.invoices.map((invoice) => (
              <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs" dir="ltr">
                      {invoice.number}
                    </span>
                    <StatusBadge tone={TONE[invoice.status]}>{copy.invoiceStatuses[invoice.status]}</StatusBadge>
                  </p>
                  <p className="text-muted-foreground tabular-nums">
                    {formatMoney(invoice.amount, invoice.currency, locale)} · {formatDate(invoice.periodStart, locale)} –{' '}
                    {formatDate(invoice.periodEnd, locale)} · {dict.plan.names[invoice.plan]}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {invoice.status === 'draft' && (
                    <Button size="sm" disabled={busy !== null} onClick={() => void act(invoice, 'send', copy.sent)}>
                      {copy.send}
                    </Button>
                  )}
                  {invoice.status === 'sent' && (
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setPaying(invoice)}>
                      {copy.markPaid}
                    </Button>
                  )}
                  {(invoice.status === 'draft' || invoice.status === 'sent') && (
                    <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void act(invoice, 'void', copy.voided)}>
                      {copy.void}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {creating && <InvoiceDialog university={university} onSaved={onSaved} onOpenChange={setCreating} />}
      {paying && <MarkPaidDialog invoice={paying} onSaved={onSaved} onOpenChange={(open) => !open && setPaying(null)} />}
    </Card>
  )
}

function InvoiceDialog({ university, onSaved, onOpenChange }: CardProps & { onOpenChange: (open: boolean) => void }) {
  const { dict, format } = useI18n()
  const copy = dict.platform.invoiceForm
  const [values, setValues] = useState({ periodStart: '', periodEnd: '', amount: '', currency: 'USD', dueOn: '', notes: '' })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const set = (key: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }))

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amount = values.amount.trim()
    if (!values.periodStart || !values.periodEnd || !amount) return setError(copy.required)
    if (!AMOUNT.test(amount) || Number(amount) <= 0) return setError(copy.amountInvalid)
    if (values.periodEnd < values.periodStart) return setError(copy.periodInvalid)
    setError('')
    setSubmitting(true)
    try {
      const saved = await platformRequest<PlatformUniversity>(`/universities/${university.id}/invoices`, {
        method: 'POST',
        body: { ...values, amount, dueOn: values.dueOn || null, notes: values.notes.trim() },
      })
      toast.success(format(copy.created, { number: saved.invoices[0]?.number ?? '' }))
      onSaved(saved)
      onOpenChange(false)
    } catch {
      setError(copy.failed)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="invoice-start" label={copy.periodStart}>
              <Input id="invoice-start" type="date" value={values.periodStart} onChange={set('periodStart')} />
            </FormField>
            <FormField id="invoice-end" label={copy.periodEnd}>
              <Input id="invoice-end" type="date" value={values.periodEnd} onChange={set('periodEnd')} />
            </FormField>
            <FormField id="invoice-amount" label={copy.amount}>
              <Input id="invoice-amount" inputMode="decimal" dir="ltr" value={values.amount} onChange={set('amount')} />
            </FormField>
            <FormField id="invoice-currency" label={copy.currency}>
              <NativeSelect id="invoice-currency" value={values.currency} onChange={set('currency')}>
                {CURRENCIES.map((currency) => (
                  <option key={currency} value={currency}>
                    {currency}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="invoice-due" label={copy.dueOn}>
              <Input id="invoice-due" type="date" value={values.dueOn} onChange={set('dueOn')} />
            </FormField>
          </div>
          <FormField id="invoice-notes" label={copy.notes}>
            <Textarea id="invoice-notes" rows={2} maxLength={1000} value={values.notes} onChange={set('notes')} />
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {copy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function MarkPaidDialog({
  invoice,
  onSaved,
  onOpenChange,
}: {
  invoice: Invoice
  onSaved: (university: PlatformUniversity) => void
  onOpenChange: (open: boolean) => void
}) {
  const { dict, format } = useI18n()
  const copy = dict.platform.markPaid
  const [paidOn, setPaidOn] = useState(today())
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!paidOn) return
    setSubmitting(true)
    try {
      onSaved(await platformRequest<PlatformUniversity>(`/invoices/${invoice.id}/paid`, { method: 'POST', body: { paidOn } }))
      toast.success(format(dict.platform.university.paid, { number: invoice.number }))
      onOpenChange(false)
    } catch {
      toast.error(dict.platform.university.invoiceFailed)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{format(copy.title, { number: invoice.number })}</DialogTitle>
          </DialogHeader>
          <FormField id="invoice-paid-on" label={copy.paidOn}>
            <Input id="invoice-paid-on" type="date" value={paidOn} onChange={(event) => setPaidOn(event.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {copy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
