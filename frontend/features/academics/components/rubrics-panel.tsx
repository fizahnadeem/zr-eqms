'use client'

import type { Rubric } from '@/features/academics/types'
import { rubricTotal } from '@/features/academics/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function RubricsPanel({ rubrics }: { rubrics: Rubric[] }) {
  const { dict } = useI18n()

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.academics.rubrics.description}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {rubrics.map((rubric) => {
          const total = rubricTotal(rubric)
          return (
            <section key={rubric.id} aria-labelledby={`rubric-${rubric.id}`} className="space-y-4 rounded-lg border border-border bg-card p-5">
              <header className="space-y-1">
                <p className="text-sm text-muted-foreground">{`${dict.academics.rubrics.course}: ${rubric.course}`}</p>
                <h2 id={`rubric-${rubric.id}`} className="font-semibold text-balance">{rubric.title}</h2>
              </header>
              <table className="w-full text-sm">
                <caption className="sr-only">{dict.academics.rubrics.criteria}</caption>
                <thead>
                  <tr className="border-b border-border text-start">
                    <th scope="col" className="py-2 text-start font-medium">{dict.academics.rubrics.criteria}</th>
                    <th scope="col" className="py-2 text-end font-medium">{dict.academics.rubrics.weight}</th>
                  </tr>
                </thead>
                <tbody>
                  {rubric.criteria.map((criterion) => (
                    <tr key={criterion.id} className="border-b border-border/60">
                      <th scope="row" className="py-2 text-start font-normal">{criterion.name}</th>
                      <td className="py-2 text-end tabular-nums">{`${criterion.weight}%`}</td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className="pt-3 text-start font-semibold">{dict.academics.rubrics.total}</th>
                    <td className="pt-3 text-end font-semibold tabular-nums">{`${total}%`}</td>
                  </tr>
                </tbody>
              </table>
            </section>
          )
        })}
      </div>
    </div>
  )
}
