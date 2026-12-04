'use client'

import type { CorrectiveAction } from '@/features/audits/types'
import { ACTION_STATUSES } from '@/features/audits/utils'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Every corrective action by status. Overdue is written out, not only coloured. Opening one shows its finding. */
export function ActionBoard({ actions, onOpen }: { actions: CorrectiveAction[]; onOpen: (findingId: string) => void }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.audits

  if (actions.length === 0) return <p className="text-sm text-muted-foreground">{copy.actions.noneAtAll}</p>
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {ACTION_STATUSES.map((status) => {
        const column = actions.filter((action) => action.status === status)
        return (
          <section key={status} aria-labelledby={`board-${status}`} className="space-y-2 rounded-lg bg-muted/40 p-3">
            <h3 id={`board-${status}`} className="text-sm font-semibold">
              {`${copy.actionStatus[status]} (${column.length})`}
            </h3>
            <ul className="space-y-2">
              {column.map((action) => (
                <li key={action.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(action.findingId)}
                    className="w-full space-y-1 rounded-md border border-border bg-card p-3 text-start text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="block font-medium">{action.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {format(copy.actions.boardLine, { code: action.findingCode, owner: action.ownerName, date: formatDate(action.dueOn, locale) })}
                    </span>
                    {action.overdue && <span className="block text-xs font-medium text-destructive">{copy.actions.overdue}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
