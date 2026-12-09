'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { downloadServerCsv } from '@/features/admin/export-csv'
import type { AdminUser, AuditEntry } from '@/features/admin/types'
import { downloadCsv, toCsv, type CsvColumn } from '@/lib/csv'
import { useI18n } from '@/lib/i18n/i18n-context'
import { recordExport } from '@/lib/store/actions'

const USER_EXPORT_COLUMNS: CsvColumn<AdminUser>[] = (['name', 'email', 'role', 'program', 'status', 'lastActive'] as const).map(
  (key) => ({ header: key, value: (row) => row[key] }),
)
const AUDIT_EXPORT_COLUMNS: CsvColumn<AuditEntry>[] = (['at', 'actor', 'action', 'target'] as const).map((key) => ({
  header: key,
  value: (row) => row[key],
}))

interface DataExportsPanelProps {
  users: AdminUser[]
  entries: AuditEntry[]
  live: boolean
}

/** Signed in (phase 11): the server builds each file from the full records and audits it. Demo: built here. */
export function DataExportsPanel({ users, entries, live }: DataExportsPanelProps) {
  const { dict } = useI18n()
  const columns = dict.admin.exports.columns
  const [busy, setBusy] = useState<string | null>(null)

  async function download(dataset: { id: 'users' | 'audit-log'; label: string; filename: string; buildCsv: () => string }) {
    if (!live) {
      downloadCsv(dataset.filename, dataset.buildCsv())
      recordExport(dataset.label)
      return
    }
    setBusy(dataset.id)
    try {
      await downloadServerCsv(dataset.id)
      toast.success(dict.admin.exports.done)
    } catch {
      toast.error(dict.admin.exports.failed)
    } finally {
      setBusy(null)
    }
  }

  const datasets = [
    {
      id: 'users' as const,
      label: dict.admin.exports.datasets.users,
      rowCount: users.length,
      filename: 'users.csv',
      buildCsv: () => toCsv(users, USER_EXPORT_COLUMNS),
    },
    {
      id: 'audit-log' as const,
      label: dict.admin.exports.datasets.auditLog,
      rowCount: live ? null : entries.length,
      filename: 'audit-log.csv',
      buildCsv: () => toCsv(entries, AUDIT_EXPORT_COLUMNS),
    },
  ]

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.admin.exports.description}</p>
      {live && <p className="text-sm text-muted-foreground">{dict.admin.exports.serverNote}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[480px] text-sm">
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              <th scope="col" className="p-3 text-start font-medium">{columns.dataset}</th>
              <th scope="col" className="p-3 text-end font-medium">{columns.rows}</th>
              <th scope="col" className="p-3 text-end font-medium">{columns.action}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {datasets.map((dataset) => (
              <tr key={dataset.id}>
                <th scope="row" className="p-3 text-start font-medium">{dataset.label}</th>
                <td className="p-3 text-end tabular-nums">{dataset.rowCount ?? '—'}</td>
                <td className="p-3 text-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => void download(dataset)}
                  >
                    {dict.admin.exports.download}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
