'use client'

import { Check, Minus } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { StatusBadge, type StatusTone } from '@/components/shared/status-badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { PlanFeature } from '@/features/auth/types'
import type { MyPlan } from '@/features/admin/types'
import { apiRequest } from '@/lib/api/browser-client'
import { formatDate, formatGb, formatMoney } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

const FEATURES: PlanFeature[] = ['ai', 'outcomes', 'quality', 'extraRegulators', 'sso']
const STATUS_TONE: Record<string, StatusTone> = { sent: 'warning', paid: 'success', void: 'neutral', draft: 'neutral' }

/** COM-1: the university's plan, usage and sent invoices, read-only. Changes are asked for by email. */
export function PlanPanel() {
  const { dict, format, locale } = useI18n()
  const copy = dict.plan.admin
  const [data, setData] = useState<MyPlan | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await apiRequest<MyPlan>('/plan'))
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
  if (!data) return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>
  const [before, after = ''] = copy.contact.split('{email}')

  return (
    <div className="space-y-6" data-testid="plan-panel">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{copy.planTitle}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="text-2xl font-semibold">{dict.plan.names[data.plan]}</p>
              <p className="text-sm text-muted-foreground">
                {data.renewsOn ? format(copy.renews, { date: formatDate(data.renewsOn, locale) }) : copy.noRenewal}
              </p>
            </div>
            <ul className="space-y-2 text-sm">
              {FEATURES.map((feature) => {
                const included = data.features.includes(feature)
                return (
                  <li key={feature} className="flex items-start gap-2">
                    {included ? (
                      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                    ) : (
                      <Minus aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className={included ? undefined : 'text-muted-foreground'}>
                      {dict.plan.features[feature]}
                      <span className="sr-only"> ({included ? copy.included : copy.notIncluded})</span>
                    </span>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{copy.usageTitle}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-4 text-sm">
              <div>
                <dt className="text-muted-foreground">{copy.users}</dt>
                <dd className="font-medium tabular-nums">
                  {data.limits.maxUsers === null
                    ? format(copy.usersUnlimited, { used: data.usage.users })
                    : format(copy.usersOf, { used: data.usage.users, max: data.limits.maxUsers })}
                </dd>
                <dd className="text-xs text-muted-foreground">{copy.usersNote}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{copy.storage}</dt>
                <dd className="font-medium tabular-nums">
                  {format(copy.storageOf, { used: formatGb(data.usage.storageBytes, locale), max: data.limits.storageGb })}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
      <section aria-labelledby="invoices-heading" className="space-y-3">
        <h2 id="invoices-heading" className="font-medium">
          {copy.invoicesTitle}
        </h2>
        {data.invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noInvoices}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{copy.columns.number}</TableHead>
                  <TableHead>{copy.columns.period}</TableHead>
                  <TableHead className="text-end">{copy.columns.amount}</TableHead>
                  <TableHead>{copy.columns.status}</TableHead>
                  <TableHead>{copy.columns.due}</TableHead>
                  <TableHead>{copy.columns.paid}</TableHead>
                  <TableHead>
                    <span className="sr-only">{copy.columns.print}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.invoices.map((invoice) => (
                  <TableRow key={invoice.id}>
                    <TableCell className="font-mono text-xs" dir="ltr">
                      {invoice.number}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatDate(invoice.periodStart, locale)} – {formatDate(invoice.periodEnd, locale)}
                    </TableCell>
                    <TableCell className="text-end tabular-nums">{formatMoney(invoice.amount, invoice.currency, locale)}</TableCell>
                    <TableCell>
                      <StatusBadge tone={STATUS_TONE[invoice.status] ?? 'neutral'}>{copy.statuses[invoice.status]}</StatusBadge>
                    </TableCell>
                    <TableCell className="tabular-nums">{invoice.dueOn ? formatDate(invoice.dueOn, locale) : '—'}</TableCell>
                    <TableCell className="tabular-nums">{invoice.paidOn ? formatDate(invoice.paidOn, locale) : '—'}</TableCell>
                    <TableCell>
                      <Link
                        href={`/admin/invoices/${invoice.id}/print`}
                        aria-label={format(copy.printInvoice, { number: invoice.number })}
                        className="text-sm font-medium text-brand underline-offset-4 hover:underline"
                      >
                        {copy.columns.print}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
      <p className="text-sm text-muted-foreground">
        {before}
        <a href={`mailto:${data.contactEmail}`} className="font-medium text-brand underline-offset-4 hover:underline">
          {data.contactEmail}
        </a>
        {after}
      </p>
    </div>
  )
}
