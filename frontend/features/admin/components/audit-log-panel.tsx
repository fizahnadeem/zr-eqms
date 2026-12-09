'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ErrorState } from '@/components/shared/error-state'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { downloadServerCsv } from '@/features/admin/export-csv'
import { AUDIT_ACTIONS, type AuditEntry } from '@/features/admin/types'
import { formatAdminDateTime } from '@/features/admin/utils'
import { apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const PAGE = 50

interface Filters {
  action: string
  actor: string
  from: string
  to: string
}

const NO_FILTERS: Filters = { action: '', actor: '', from: '', to: '' }

export function auditQuery(filters: Filters, before?: string, limit?: number): string {
  const params = new URLSearchParams()
  if (filters.action) params.set('action', filters.action)
  if (filters.actor.trim()) params.set('actor', filters.actor.trim())
  if (filters.from) params.set('from', filters.from)
  if (filters.to) params.set('to', filters.to)
  if (before) params.set('before', before)
  if (limit) params.set('limit', String(limit))
  const text = params.toString()
  return text ? `?${text}` : ''
}

/**
 * The audit log (rule 3.4). Signed in (phase 11): filtered and paged on the server (GET /v1/audit-log, 50 at a
 * time, newest first), and the filtered entries export as CSV. Demo mode: the local entries, filtered here.
 */
export function AuditLogPanel({ entries, live }: { entries: AuditEntry[]; live: boolean }) {
  const { dict, locale } = useI18n()
  const copy = dict.admin.auditLog
  const [draft, setDraft] = useState<Filters>(NO_FILTERS)
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [rows, setRows] = useState<AuditEntry[]>([])
  const [more, setMore] = useState(false)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(live ? 'loading' : 'ready')
  const [exporting, setExporting] = useState(false)

  const load = useCallback(
    async (next: Filters, before?: string) => {
      if (!live) return
      if (!before) setState('loading')
      try {
        const page = await apiRequest<AuditEntry[]>(`/audit-log${auditQuery(next, before, PAGE)}`)
        setRows((current) => (before ? [...current, ...page] : page))
        setMore(page.length === PAGE)
        setState('ready')
      } catch {
        setState('error')
      }
    },
    [live],
  )

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(filters)
  }, [load, filters])

  const local = useMemo(
    () =>
      entries.filter(
        (entry) =>
          (!filters.action || entry.action === filters.action) &&
          (!filters.actor.trim() || entry.actor.toLowerCase().includes(filters.actor.trim().toLowerCase())) &&
          (!filters.from || entry.at.slice(0, 10) >= filters.from) &&
          (!filters.to || entry.at.slice(0, 10) <= filters.to),
      ),
    [entries, filters],
  )
  const shown = live ? rows : local

  async function exportFiltered() {
    setExporting(true)
    try {
      await downloadServerCsv('audit-log', auditQuery(filters))
      toast.success(dict.admin.exports.done)
    } catch {
      toast.error(dict.admin.exports.failed)
    } finally {
      setExporting(false)
    }
  }

  const actionLabel = (action: string) => (copy.actions as Record<string, string>)[action] ?? action
  const sortedActions = [...AUDIT_ACTIONS].sort((a, b) => actionLabel(a).localeCompare(actionLabel(b), locale))

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{copy.description}</p>
      <form
        aria-label={copy.filters.title}
        className="grid gap-3 rounded-lg border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_auto_auto_auto]"
        onSubmit={(event) => {
          event.preventDefault()
          setFilters(draft)
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="audit-action">{copy.filters.action}</Label>
          <NativeSelect id="audit-action" value={draft.action} onChange={(event) => setDraft({ ...draft, action: event.target.value })}>
            <option value="">{copy.filters.allActions}</option>
            {sortedActions.map((action) => (
              <option key={action} value={action}>
                {actionLabel(action)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-actor">{copy.filters.actor}</Label>
          <Input id="audit-actor" value={draft.actor} maxLength={120} placeholder={copy.filters.actorPlaceholder} onChange={(event) => setDraft({ ...draft, actor: event.target.value })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-from">{copy.filters.from}</Label>
          <Input id="audit-from" type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-to">{copy.filters.to}</Label>
          <Input id="audit-to" type="date" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" size="sm">
            {copy.filters.apply}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setDraft(NO_FILTERS)
              setFilters(NO_FILTERS)
            }}
          >
            {copy.filters.clear}
          </Button>
        </div>
      </form>
      {live && (
        <div className="flex justify-end">
          <Button type="button" variant="outline" size="sm" disabled={exporting} onClick={() => void exportFiltered()}>
            {copy.exportFiltered}
          </Button>
        </div>
      )}
      {state === 'error' ? (
        <ErrorState onRetry={() => void load(filters)} />
      ) : state === 'loading' ? (
        <p aria-busy="true" className="text-sm text-muted-foreground">
          {dict.common.loading}
        </p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.empty}</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full min-w-[680px] text-sm">
              <caption className="sr-only">{dict.admin.tabs.auditLog}</caption>
              <thead className="bg-muted/50 text-muted-foreground">
                <tr>
                  <th scope="col" className="p-3 text-start font-medium">{copy.columns.time}</th>
                  <th scope="col" className="p-3 text-start font-medium">{copy.columns.actor}</th>
                  <th scope="col" className="p-3 text-start font-medium">{copy.columns.action}</th>
                  <th scope="col" className="p-3 text-start font-medium">{copy.columns.target}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((entry) => (
                  <tr key={entry.id}>
                    <td className="p-3">
                      <time dateTime={entry.at} className="tabular-nums">
                        {formatAdminDateTime(entry.at, locale)}
                      </time>
                    </td>
                    <td className="p-3 font-medium">{entry.actor}</td>
                    <td className="p-3">{actionLabel(entry.action)}</td>
                    <td className="p-3 text-muted-foreground">
                      <span dir="auto">{entry.target}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {live && (
            <div className="flex justify-center">
              {more ? (
                <Button type="button" variant="outline" size="sm" onClick={() => void load(filters, rows.at(-1)?.id)}>
                  {copy.loadMore}
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">{copy.end}</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
