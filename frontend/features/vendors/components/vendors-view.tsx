import { StatusBadge } from '@/components/shared/status-badge'
import { formatGovernanceDate, policyReviewState, policyStateTone } from '@/features/governance/utils'
import type { Vendor } from '@/features/vendors/types'
import { dueDiligenceTone, vendorRiskTone } from '@/features/vendors/utils'
import type { Dictionary } from '@/lib/i18n/en'

interface VendorsViewProps {
  vendors: Vendor[]
  labels: Dictionary['vendors']
  locale: string
  referenceDate: string
}

export function VendorsView({ vendors, labels, locale, referenceDate }: VendorsViewProps) {
  const rows = vendors.map((vendor) => ({
    vendor,
    review: policyReviewState(vendor.nextReview, referenceDate),
  }))
  const overdueReviews = rows.filter((row) => row.review === 'overdue').length
  const expiredDiligence = vendors.filter((vendor) => vendor.dueDiligence === 'expired').length
  const summary = [
    { label: labels.summary.total, value: vendors.length },
    { label: labels.summary.overdueReview, value: overdueReviews },
    { label: labels.summary.expiredDiligence, value: expiredDiligence },
  ]

  return (
    <section aria-label={labels.title} className="space-y-6">
      <dl className="grid gap-4 sm:grid-cols-3">
        {summary.map((item) => (
          <div key={item.label} className="rounded-lg border border-border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{item.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{item.value}</dd>
          </div>
        ))}
      </dl>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[56rem] text-sm">
          <caption className="sr-only">{labels.title}</caption>
          <thead className="bg-muted/50 text-start text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 text-start font-medium">{labels.columns.vendor}</th>
              <th scope="col" className="px-4 py-3 text-start font-medium">{labels.columns.service}</th>
              <th scope="col" className="px-4 py-3 text-start font-medium">{labels.columns.risk}</th>
              <th scope="col" className="px-4 py-3 text-start font-medium">{labels.columns.dueDiligence}</th>
              <th scope="col" className="px-4 py-3 text-start font-medium">{labels.columns.contractEnd}</th>
              <th scope="col" className="px-4 py-3 text-start font-medium">{labels.columns.nextReview}</th>
              <th scope="col" className="px-4 py-3 text-start font-medium">{labels.columns.owner}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(({ vendor, review }) => (
              <tr key={vendor.id} className="align-top">
                <th scope="row" className="px-4 py-3 text-start font-medium text-foreground">{vendor.name}</th>
                <td className="px-4 py-3 text-muted-foreground">{vendor.service}</td>
                <td className="px-4 py-3">
                  <StatusBadge tone={vendorRiskTone(vendor.risk)}>{labels.risk[vendor.risk]}</StatusBadge>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge tone={dueDiligenceTone(vendor.dueDiligence)}>
                    {labels.diligence[vendor.dueDiligence]}
                  </StatusBadge>
                </td>
                <td className="px-4 py-3 tabular-nums text-muted-foreground">
                  {formatGovernanceDate(vendor.contractEnd, locale)}
                </td>
                <td className="space-y-2 px-4 py-3">
                  <p className="tabular-nums text-muted-foreground">{formatGovernanceDate(vendor.nextReview, locale)}</p>
                  <StatusBadge tone={policyStateTone(review)}>{labels.review[review]}</StatusBadge>
                </td>
                <td className="px-4 py-3 text-muted-foreground">{vendor.owner}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
