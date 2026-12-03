import { CRITERION_STATUSES, type Framework } from '@/features/accreditation/types'
import { formatGovernanceDate } from '@/features/governance/utils'
import type { Committee, Policy } from '@/features/governance/types'
import type { Dictionary } from '@/lib/i18n/en'

interface TransparencyContentProps {
  labels: Dictionary['transparency']
  locale: string
  frameworks: Framework[]
  policies: Policy[]
  committees: Committee[]
}

export function TransparencyContent({ labels, locale, frameworks, policies, committees }: TransparencyContentProps) {
  return (
    <div className="space-y-12">
      <section aria-labelledby="transparency-accreditation" className="space-y-4">
        <div className="space-y-1">
          <h2 id="transparency-accreditation" className="text-2xl font-semibold text-balance">
            {labels.accreditation.title}
          </h2>
          <p className="text-muted-foreground">{labels.accreditation.description}</p>
        </div>
        <ul className="grid gap-4 md:grid-cols-2">
          {frameworks.map((framework) => (
            <li key={framework.id} className="space-y-4 rounded-lg border border-border bg-card p-5">
              <div className="space-y-1">
                <h3 className="font-semibold">{framework.name}</h3>
                <p className="text-sm text-muted-foreground">{framework.body}</p>
              </div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {CRITERION_STATUSES.map((status) => (
                  <div key={status} className="rounded-md bg-muted/50 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{labels.accreditation.statuses[status]}</dt>
                    <dd className="text-lg font-semibold tabular-nums">
                      {framework.criteria.filter((criterion) => criterion.status === status).length}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="transparency-policies" className="space-y-4">
        <div className="space-y-1">
          <h2 id="transparency-policies" className="text-2xl font-semibold text-balance">
            {labels.policies.title}
          </h2>
          <p className="text-muted-foreground">{labels.policies.description}</p>
        </div>
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
          {policies.map((policy) => (
            <li key={policy.id} className="flex flex-wrap items-baseline justify-between gap-2 bg-card px-5 py-4">
              <h3 className="font-medium">{policy.title}</h3>
              <p className="text-sm text-muted-foreground">
                {labels.policies.version} {policy.version} · {labels.policies.approvedOn}{' '}
                {formatGovernanceDate(policy.approvedOn, locale)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="transparency-committees" className="space-y-4">
        <div className="space-y-1">
          <h2 id="transparency-committees" className="text-2xl font-semibold text-balance">
            {labels.committees.title}
          </h2>
          <p className="text-muted-foreground">{labels.committees.description}</p>
        </div>
        <ul className="grid gap-4 md:grid-cols-2">
          {committees.map((committee) => (
            <li key={committee.id} className="space-y-2 rounded-lg border border-border bg-card p-5">
              <h3 className="font-semibold">{committee.name}</h3>
              <p className="text-sm text-muted-foreground">{committee.purpose}</p>
              <p className="text-sm">
                <span className="text-muted-foreground">{labels.committees.chair}: </span>
                {committee.chair}
              </p>
              <p className="text-sm">
                <span className="text-muted-foreground">{labels.committees.cadence}: </span>
                {labels.committees.cadenceLabels[committee.cadence]}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="transparency-vendors" className="space-y-4">
        <div className="space-y-1">
          <h2 id="transparency-vendors" className="text-2xl font-semibold text-balance">
            {labels.vendors.title}
          </h2>
          <p className="max-w-2xl text-pretty text-muted-foreground">{labels.vendors.description}</p>
        </div>
        <a
          href={`mailto:${labels.vendors.email}`}
          className="inline-flex font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {labels.vendors.contactLabel}
        </a>
      </section>
    </div>
  )
}
