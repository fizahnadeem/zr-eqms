'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ImportFrameworkDialog } from '@/features/accreditation/components/import-framework-dialog'
import { toCriterion } from '@/features/accreditation/live-utils'
import { useImportedFrameworks } from '@/features/accreditation/use-imported-frameworks'
import { readinessScore } from '@/features/accreditation/utils'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Signed in only: the university's imported framework versions with live readiness (ACC-1, ACC-2), and import. */
export function ImportedFrameworks() {
  const { dict, locale } = useI18n()
  const copy = dict.accreditation.imported
  const { canAdminister } = usePermissions()
  const { live, frameworks, state, importFramework } = useImportedFrameworks()
  const [importing, setImporting] = useState(false)

  if (!live) return null

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>
            <h2>{copy.title}</h2>
          </CardTitle>
          <CardDescription>{copy.description}</CardDescription>
        </div>
        {canAdminister && <Button onClick={() => setImporting(true)}>{copy.import}</Button>}
      </CardHeader>
      <CardContent aria-busy={state === 'loading' || undefined}>
        {state === 'error' ? (
          <p role="alert" className="text-sm text-destructive">
            {copy.loadFailed}
          </p>
        ) : frameworks.length === 0 ? (
          state === 'ready' && <p className="text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <caption className="sr-only">{copy.title}</caption>
              <thead className="text-muted-foreground">
                <tr>
                  <th scope="col" className="p-2 text-start font-medium">{copy.columns.name}</th>
                  <th scope="col" className="p-2 text-start font-medium">{copy.columns.version}</th>
                  <th scope="col" className="p-2 text-end font-medium">{copy.columns.criteria}</th>
                  <th scope="col" className="p-2 text-start font-medium">{copy.columns.imported}</th>
                  <th scope="col" className="p-2 text-end font-medium">{copy.readiness}</th>
                  <th scope="col" className="p-2">
                    <span className="sr-only">{copy.open}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {frameworks.map((framework) => (
                  <tr key={framework.id}>
                    <th scope="row" className="p-2 text-start font-medium">
                      {framework.name}
                      <span className="block text-xs font-normal text-muted-foreground">{framework.body}</span>
                    </th>
                    <td className="p-2">{framework.version}</td>
                    <td className="p-2 text-end tabular-nums">{framework.criteriaCount}</td>
                    <td className="p-2">{formatDate(framework.importedOn, locale)}</td>
                    <td className="p-2 text-end tabular-nums">{readinessScore(framework.criteria.map(toCriterion))}%</td>
                    <td className="p-2 text-end">
                      <Link
                        href={`/accreditation/${framework.id}`}
                        aria-label={`${copy.open}: ${framework.name} ${framework.version}`}
                        className="rounded-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {copy.open}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
      {importing && <ImportFrameworkDialog onImport={importFramework} onOpenChange={setImporting} />}
    </Card>
  )
}
