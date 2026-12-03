'use client'

import type { AuditEntry } from '@/features/admin/types'
import { formatAdminDateTime } from '@/features/admin/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function AuditLogPanel({ entries }: { entries: AuditEntry[] }) {
  const { dict, locale } = useI18n()
  const columns = dict.admin.auditLog.columns

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.admin.auditLog.description}</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[680px] text-sm">
          <caption className="sr-only">{dict.admin.tabs.auditLog}</caption>
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              <th scope="col" className="p-3 text-start font-medium">{columns.time}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.actor}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.action}</th>
              <th scope="col" className="p-3 text-start font-medium">{columns.target}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="p-3">
                  <time dateTime={entry.at} className="tabular-nums">
                    {formatAdminDateTime(entry.at, locale)}
                  </time>
                </td>
                <td className="p-3 font-medium">{entry.actor}</td>
                <td className="p-3">{dict.admin.auditLog.actions[entry.action] ?? entry.action}</td>
                <td className="p-3 text-muted-foreground">{entry.target}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
