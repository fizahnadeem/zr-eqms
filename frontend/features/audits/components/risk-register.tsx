'use client'

import { StatusBadge } from '@/components/shared/status-badge'
import type { Risk } from '@/features/audits/types'
import { riskLevel, riskLevelTone, riskScore } from '@/features/audits/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function RiskRegister({ risks }: { risks: Risk[] }) {
  const { dict } = useI18n()

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full min-w-[44rem] text-sm">
        <caption className="p-3 text-start text-muted-foreground">{dict.audits.risks.caption}</caption>
        <thead className="bg-muted/50 text-start">
          <tr>
            <th scope="col" className="p-3 text-start font-medium">{dict.audits.risks.risk}</th>
            <th scope="col" className="p-3 text-start font-medium">{dict.audits.risks.likelihood}</th>
            <th scope="col" className="p-3 text-start font-medium">{dict.audits.risks.impact}</th>
            <th scope="col" className="p-3 text-start font-medium">{dict.audits.risks.score}</th>
            <th scope="col" className="p-3 text-start font-medium">{dict.audits.risks.level}</th>
            <th scope="col" className="p-3 text-start font-medium">{dict.audits.owner}</th>
            <th scope="col" className="p-3 text-start font-medium">{dict.audits.risks.mitigation}</th>
          </tr>
        </thead>
        <tbody>
          {risks.map((risk) => {
            const score = riskScore(risk)
            const level = riskLevel(score)
            return (
              <tr key={risk.id} className="border-t border-border align-top">
                <th scope="row" className="p-3 text-start font-medium text-balance">{risk.title}</th>
                <td className="p-3 tabular-nums">{risk.likelihood}</td>
                <td className="p-3 tabular-nums">{risk.impact}</td>
                <td className="p-3 tabular-nums">{score}</td>
                <td className="p-3">
                  <StatusBadge tone={riskLevelTone(level)}>{dict.audits.risks.levels[level]}</StatusBadge>
                </td>
                <td className="p-3">{risk.owner}</td>
                <td className="p-3 text-muted-foreground">{risk.mitigation}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
