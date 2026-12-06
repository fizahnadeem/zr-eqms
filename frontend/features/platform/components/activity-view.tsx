'use client'

import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PageHeader } from '@/components/shared/page-header'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { ActivityEntry } from '@/features/platform/types'
import { usePlatformData } from '@/features/platform/use-platform-data'
import { formatDateTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/** REG-1: Super Admin sign-ins and catalogue changes (audit entries with no university), newest first. */
export function ActivityView() {
  const { dict, locale } = useI18n()
  const copy = dict.platform.activity
  const activity = usePlatformData<ActivityEntry[]>('/activity')
  const actions: Record<string, string> = copy.actions

  return (
    <>
      <PageHeader title={copy.title} description={copy.description} />
      {activity.failed ? (
        <ErrorState onRetry={() => void activity.reload()} />
      ) : !activity.data ? (
        <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>
      ) : activity.data.length === 0 ? (
        <EmptyState title={copy.empty} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.columns.at}</TableHead>
                <TableHead>{copy.columns.actor}</TableHead>
                <TableHead>{copy.columns.action}</TableHead>
                <TableHead>{copy.columns.target}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activity.data.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="tabular-nums">{formatDateTime(entry.at, locale)}</TableCell>
                  <TableCell>{entry.actor}</TableCell>
                  <TableCell>{actions[entry.action] ?? entry.action}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground" dir="ltr">
                    {entry.target}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  )
}
