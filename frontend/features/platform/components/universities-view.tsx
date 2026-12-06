'use client'

import { Plus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PageHeader } from '@/components/shared/page-header'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CreateUniversityDialog } from '@/features/platform/components/create-university-dialog'
import type { PlatformUniversity, Regulator } from '@/features/platform/types'
import { usePlatformData } from '@/features/platform/use-platform-data'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/** REG-1: every university, the regulators it follows and when its access ends. */
export function UniversitiesView() {
  const { dict, format, locale } = useI18n()
  const copy = dict.platform.universities
  const universities = usePlatformData<PlatformUniversity[]>('/universities')
  const regulators = usePlatformData<Regulator[]>('/regulators')
  const [creating, setCreating] = useState(false)

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <Button onClick={() => setCreating(true)} disabled={!regulators.data}>
            <Plus aria-hidden="true" className="size-4" />
            {copy.add}
          </Button>
        }
      />
      {universities.failed ? (
        <ErrorState onRetry={() => void universities.reload()} />
      ) : !universities.data ? (
        <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>
      ) : universities.data.length === 0 ? (
        <EmptyState title={copy.empty} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.columns.name}</TableHead>
                <TableHead>{copy.columns.plan}</TableHead>
                <TableHead>{copy.columns.regulators}</TableHead>
                <TableHead>{copy.columns.status}</TableHead>
                <TableHead>{copy.columns.accessEnds}</TableHead>
                <TableHead>
                  <span className="sr-only">{copy.open}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {universities.data.map((university) => (
                <TableRow key={university.id}>
                  <TableCell className="min-w-48 whitespace-normal">
                    <span className="font-medium">{university.name}</span>
                    <span className="block font-mono text-xs text-muted-foreground" dir="ltr">
                      {university.slug}
                    </span>
                  </TableCell>
                  <TableCell>{dict.plan.names[university.plan]}</TableCell>
                  <TableCell className="min-w-56 whitespace-normal">
                    {university.regulators.length === 0 ? (
                      <span className="text-muted-foreground">{copy.noRegulator}</span>
                    ) : (
                      <ul className="flex flex-wrap gap-1.5">
                        {university.regulators.map((regulator) => (
                          <li key={regulator.regulatorId}>
                            <StatusBadge tone={regulator.isPrimary ? 'brand' : 'neutral'}>
                              {regulator.code}
                              {regulator.isPrimary && <span className="font-normal">· {copy.primary}</span>}
                            </StatusBadge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={university.status === 'active' ? 'success' : 'warning'}>
                      {copy.statuses[university.status] ?? university.status}
                    </StatusBadge>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {university.accessExpiresOn ? formatDate(university.accessExpiresOn, locale) : copy.noEnd}
                  </TableCell>
                  <TableCell className="text-end">
                    <Link
                      href={`/platform/universities/${university.id}`}
                      aria-label={format(copy.openLabel, { name: university.name })}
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
      {creating && regulators.data && (
        <CreateUniversityDialog
          regulators={regulators.data}
          onOpenChange={setCreating}
          onCreated={() => void universities.reload()}
        />
      )}
    </>
  )
}
