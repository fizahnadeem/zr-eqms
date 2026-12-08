'use client'

import { Plus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { RegulatorFormDialog } from '@/features/platform/components/regulator-form-dialog'
import type { Regulator } from '@/features/platform/types'
import { usePlatformData } from '@/features/platform/use-platform-data'
import { useI18n } from '@/lib/i18n/i18n-context'

/** REG-1: the regulator catalogue, grouped by region. */
export function RegulatorsView() {
  const { dict, format } = useI18n()
  const copy = dict.platform.regulators
  const regulators = usePlatformData<Regulator[]>('/regulators')
  const [adding, setAdding] = useState(false)

  const sorted = [...(regulators.data ?? [])].sort(
    (a, b) => a.region.localeCompare(b.region) || a.name.localeCompare(b.name),
  )

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" className="size-4" />
            {copy.add}
          </Button>
        }
      />
      {regulators.failed ? (
        <ErrorState onRetry={() => void regulators.reload()} />
      ) : !regulators.data ? (
        <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>
      ) : sorted.length === 0 ? (
        <EmptyState title={copy.empty} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.columns.name}</TableHead>
                <TableHead>{copy.columns.region}</TableHead>
                <TableHead className="text-end">{copy.columns.documents}</TableHead>
                <TableHead className="text-end">{copy.columns.frameworks}</TableHead>
                <TableHead className="text-end">{copy.columns.universities}</TableHead>
                <TableHead>
                  <span className="sr-only">{copy.open}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((regulator) => (
                <TableRow key={regulator.id}>
                  <TableCell className="min-w-64 whitespace-normal">
                    <span className="font-medium">{regulator.name}</span>
                    <span className="block font-mono text-xs text-muted-foreground" dir="ltr">
                      {regulator.code}
                    </span>
                  </TableCell>
                  <TableCell>{regulator.region}</TableCell>
                  <TableCell className="text-end tabular-nums">
                    {regulator.documents.filter((document) => !document.superseded).length}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">{regulator.frameworks.length}</TableCell>
                  <TableCell className="text-end tabular-nums">{regulator.universities}</TableCell>
                  <TableCell className="text-end">
                    <Link
                      href={`/platform/regulators/${regulator.id}`}
                      aria-label={format(copy.openLabel, { name: regulator.name })}
                      className="font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {copy.open}
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {adding && <RegulatorFormDialog onOpenChange={setAdding} onSaved={() => void regulators.reload()} />}
    </>
  )
}
