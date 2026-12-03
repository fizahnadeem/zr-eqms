'use client'

import { useState } from 'react'
import type { Checklist } from '@/features/audits/types'
import { useI18n } from '@/lib/i18n/i18n-context'

function initialDoneState(checklists: Checklist[]): Record<string, boolean> {
  return Object.fromEntries(checklists.flatMap((checklist) => checklist.items.map((item) => [item.id, item.done])))
}

export function AuditChecklists({ checklists }: { checklists: Checklist[] }) {
  const { dict } = useI18n()
  const [doneById, setDoneById] = useState(() => initialDoneState(checklists))

  function toggleItem(itemId: string) {
    setDoneById((previous) => ({ ...previous, [itemId]: !previous[itemId] }))
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.audits.checklistsDescription}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {checklists.map((checklist) => {
          const doneCount = checklist.items.filter((item) => doneById[item.id]).length
          const total = checklist.items.length
          const percent = total === 0 ? 0 : Math.round((doneCount / total) * 100)

          return (
            <section key={checklist.id} className="space-y-4 rounded-lg border border-border bg-card p-5">
              <header className="space-y-1">
                <h2 className="font-semibold text-balance">{checklist.title}</h2>
                <p className="text-sm text-muted-foreground">{`${dict.audits.owner}: ${checklist.owner}`}</p>
              </header>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{dict.audits.checklistProgress}</span>
                  <span className="tabular-nums">{`${doneCount}/${total}`}</span>
                </div>
                <div
                  role="progressbar"
                  aria-label={checklist.title}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                  className="h-2 w-full overflow-hidden rounded-full bg-muted"
                >
                  <div className="h-full bg-brand transition-[width]" style={{ width: `${percent}%` }} />
                </div>
              </div>
              <ul className="space-y-3">
                {checklist.items.map((item) => (
                  <li key={item.id} className="flex items-start gap-3">
                    <input
                      id={item.id}
                      type="checkbox"
                      checked={Boolean(doneById[item.id])}
                      onChange={() => toggleItem(item.id)}
                      className="mt-0.5 size-4 shrink-0 accent-brand"
                    />
                    <label htmlFor={item.id} className="text-sm leading-relaxed">
                      {item.label}
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}
