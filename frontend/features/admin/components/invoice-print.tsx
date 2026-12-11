'use client'

import { BrandMark } from '@/components/shared/brand-mark'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { Button, buttonVariants } from '@/components/ui/button'
import type { MyPlan } from '@/features/admin/types'
import { useSession } from '@/features/auth/session-context'
import { apiRequest } from '@/lib/api/browser-client'
import { formatDate, formatMoney } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

/** A sent invoice of the caller's university (GET /v1/plan), laid out for printing. Administrators only. */
export function InvoicePrint({ invoiceId }: { invoiceId: string }) {
  const { dict } = useI18n()
  const session = useSession()
  const { canAdminister } = usePermissions()
  if (!session || !canAdminister) return <EmptyState title={dict.plan.invoice.unavailable} />
  return <PrintableInvoice invoiceId={invoiceId} universityName={session.universityName} />
}

function PrintableInvoice({ invoiceId, universityName }: { invoiceId: string; universityName: string }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.plan.invoice
  const [plan, setPlan] = useState<MyPlan | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      setPlan(await apiRequest<MyPlan>('/plan'))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  if (failed) return <ErrorState onRetry={() => void load()} />
  if (!plan) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }
  const invoice = plan.invoices.find((item) => item.id === invoiceId)
  if (!invoice) return <EmptyState title={copy.notFound} />
  const amount = formatMoney(invoice.amount, invoice.currency, locale)
  const date = (value: string | null) => (value ? formatDate(value, locale) : '—')

  return (
    <article className="mx-auto max-w-3xl space-y-8 print:max-w-none">
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button onClick={() => window.print()}>{copy.print}</Button>
        <Link href="/admin?tab=plan" className={buttonVariants({ variant: 'outline' })}>
          {copy.back}
        </Link>
      </div>
      <header className="flex flex-wrap items-start justify-between gap-6 border-b border-border pb-6">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{copy.from}</p>
          <p className="flex items-center gap-2 font-semibold">
            <BrandMark className="size-6" />
            {copy.issuer}
          </p>
          <p className="text-sm" dir="ltr">
            {plan.contactEmail}
          </p>
        </div>
        <div className="space-y-1 text-end">
          <h1 className="text-2xl font-semibold">{copy.title}</h1>
          <p className="font-mono text-sm" dir="ltr">
            {invoice.number}
          </p>
          {invoice.status !== 'sent' && (
            <p className="inline-block rounded border-2 border-current px-2 py-0.5 text-sm font-semibold tracking-wide uppercase">
              {invoice.status === 'paid' ? format(copy.paidOn, { date: date(invoice.paidOn) }) : dict.plan.admin.statuses[invoice.status]}
            </p>
          )}
        </div>
      </header>
      <section className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{copy.billedTo}</p>
          <p className="font-medium">{universityName}</p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{copy.issued}</dt>
          <dd className="tabular-nums">{date(invoice.issuedOn)}</dd>
          <dt className="text-muted-foreground">{copy.due}</dt>
          <dd className="tabular-nums">{date(invoice.dueOn)}</dd>
        </dl>
      </section>
      <table className="w-full text-sm">
        <thead className="border-b border-border text-muted-foreground">
          <tr>
            <th scope="col" className="py-2 text-start font-medium">{copy.item}</th>
            <th scope="col" className="py-2 text-start font-medium">{copy.period}</th>
            <th scope="col" className="py-2 text-end font-medium">{copy.amount}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-border">
            <td className="py-3">{format(copy.line, { plan: dict.plan.names[invoice.plan] })}</td>
            <td className="py-3 tabular-nums">{`${date(invoice.periodStart)} – ${date(invoice.periodEnd)}`}</td>
            <td className="py-3 text-end tabular-nums">{amount}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={2} className="py-3 text-end font-semibold">
              {copy.total}
            </th>
            <td className="py-3 text-end font-semibold tabular-nums">{amount}</td>
          </tr>
        </tfoot>
      </table>
      {invoice.notes && (
        <section className="space-y-1">
          <h2 className="text-sm font-medium">{copy.notes}</h2>
          <p dir="auto" className="text-sm whitespace-pre-line">
            {invoice.notes}
          </p>
        </section>
      )}
      <p className="text-xs text-muted-foreground">{format(copy.payment, { email: plan.contactEmail })}</p>
    </article>
  )
}
