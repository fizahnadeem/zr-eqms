'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { EarlyWarning } from '@/features/academics/types'
import { formatPercent, warningLevel, warningLevelTone } from '@/features/academics/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function EarlyWarningsTable({ warnings }: { warnings: EarlyWarning[] }) {
  const { dict, locale } = useI18n()

  if (warnings.length === 0) {
    return <p className="text-sm text-muted-foreground">{dict.academics.warnings.noWarnings}</p>
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{dict.academics.warnings.description}</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[56rem] text-sm">
          <caption className="sr-only">{dict.academics.tabs.warnings}</caption>
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.warnings.student}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.program}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.warnings.flags}</th>
              <th scope="col" className="p-3 text-end font-medium">{dict.academics.warnings.attendance}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.warnings.gpaTrend}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.warnings.advisor}</th>
              <th scope="col" className="p-3 text-start font-medium">{dict.academics.warnings.level}</th>
            </tr>
          </thead>
          <tbody>
            {warnings.map((warning) => {
              const level = warningLevel(warning.flags)
              return (
                <tr key={warning.id} className="border-t border-border align-top">
                  <th scope="row" className="p-3 text-start font-medium tabular-nums">{warning.studentCode}</th>
                  <td className="p-3 text-muted-foreground">{warning.program}</td>
                  <td className="p-3">
                    <ul className="flex flex-wrap gap-1.5">
                      {warning.flags.map((flag) => (
                        <li key={flag}>
                          <StatusBadge tone="neutral">{dict.academics.warnings.flag[flag]}</StatusBadge>
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="p-3 text-end tabular-nums">{formatPercent(warning.attendance, locale)}</td>
                  <td className="p-3">{dict.academics.warnings.gpaTrendLabel[warning.gpaTrend]}</td>
                  <td className="p-3">{warning.advisor}</td>
                  <td className="p-3">
                    <StatusBadge tone={warningLevelTone(level)}>{dict.academics.warnings.levels[level]}</StatusBadge>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
