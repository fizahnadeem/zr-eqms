'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { CurriculumVersion } from '@/features/academics/types'
import { curriculumStatusTone, formatAcademicDate } from '@/features/academics/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function CurriculumVersions({ versions }: { versions: CurriculumVersion[] }) {
  const { dict, locale } = useI18n()

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.academics.curriculum.description}</p>
      <ul className="grid gap-4 lg:grid-cols-2">
        {versions.map((version) => (
          <li key={version.id}>
            <article className="h-full space-y-4 rounded-lg border border-border bg-card p-5">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h2 className="font-semibold text-balance">{version.program}</h2>
                  <p className="text-sm text-muted-foreground">{`${dict.academics.version} ${version.version}`}</p>
                </div>
                <StatusBadge tone={curriculumStatusTone(version.status)}>
                  {dict.academics.curriculum.status[version.status]}
                </StatusBadge>
              </header>

              <div className="space-y-1 text-sm">
                <p className="text-muted-foreground">{dict.academics.curriculum.changes}</p>
                <p className="leading-relaxed">{version.changes}</p>
              </div>

              <p className="text-sm text-muted-foreground">
                {dict.academics.curriculum.effectiveFrom}:{' '}
                <time dateTime={version.effectiveFrom} className="tabular-nums text-foreground">
                  {formatAcademicDate(version.effectiveFrom, locale)}
                </time>
              </p>

              <section aria-labelledby={`approvals-${version.id}`} className="space-y-2">
                <h3 id={`approvals-${version.id}`} className="text-sm font-semibold">
                  {dict.academics.curriculum.approvals}
                </h3>
                <ol className="divide-y divide-border">
                  {version.approvals.map((step) => (
                    <li key={step.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="block font-medium">{step.step}</span>
                        <span className="block text-xs text-muted-foreground">{step.approver}</span>
                      </span>
                      {step.done && step.date ? (
                        <time dateTime={step.date} className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {formatAcademicDate(step.date, locale)}
                        </time>
                      ) : (
                        <span className="shrink-0 text-xs text-muted-foreground">{dict.academics.curriculum.pending}</span>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            </article>
          </li>
        ))}
      </ul>
    </div>
  )
}
