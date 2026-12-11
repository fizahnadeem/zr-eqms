'use client'

import { LEVEL_FILL, RISK_LEVELS, SCALE, heatmapCounts, riskLevel, type Risk } from '@/features/audits/risks'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'

export interface Cell {
  likelihood: number
  impact: number
}

/** RSK-1: a 5 x 5 grid of open risks, likelihood up the side and impact along the bottom. Each cell is a button
 * that filters the list below; it carries its count and an accessible name, so colour is never the only cue. */
export function RiskHeatmap({ risks, selected, onSelect }: { risks: Risk[]; selected: Cell | null; onSelect: (cell: Cell | null) => void }) {
  const { dict, format } = useI18n()
  const copy = dict.audits.risks
  const counts = heatmapCounts(risks)
  const rows = [...SCALE].reverse()

  return (
    <section aria-labelledby="risk-heatmap-title" className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div>
        <h3 id="risk-heatmap-title" className="text-sm font-medium">{copy.heatmap}</h3>
        <p className="text-xs text-muted-foreground">{copy.heatmapHint}</p>
      </div>
      <div className="flex gap-2">
        <p className="flex w-4 shrink-0 items-center justify-center text-xs text-muted-foreground [writing-mode:vertical-rl] rotate-180">
          {copy.likelihood}
        </p>
        <div className="min-w-0 flex-1">
          <div role="group" aria-label={copy.heatmap} className="grid grid-cols-[1.5rem_repeat(5,minmax(0,1fr))] gap-0.5">
            {rows.map((likelihood) => (
              <div key={likelihood} className="contents">
                <span className="flex items-center justify-center text-xs tabular-nums text-muted-foreground">{likelihood}</span>
                {SCALE.map((impact) => {
                  const count = counts.get(`${likelihood}-${impact}`) ?? 0
                  const level = riskLevel(likelihood * impact)
                  const active = selected?.likelihood === likelihood && selected.impact === impact
                  return (
                    <button
                      key={impact}
                      type="button"
                      aria-pressed={active}
                      aria-label={format(copy.cell, { likelihood, impact, level: copy.level[level], count })}
                      title={format(copy.cell, { likelihood, impact, level: copy.level[level], count })}
                      onClick={() => onSelect(active ? null : { likelihood, impact })}
                      className={cn(
                        'flex h-11 items-center justify-center rounded-sm text-sm font-medium tabular-nums text-foreground outline-none transition-shadow sm:h-12',
                        'focus-visible:ring-2 focus-visible:ring-ring hover:ring-2 hover:ring-border',
                        LEVEL_FILL[level],
                        active && 'ring-2 ring-foreground hover:ring-foreground',
                        count === 0 && 'text-transparent',
                      )}
                    >
                      {count}
                    </button>
                  )
                })}
              </div>
            ))}
            <span />
            {SCALE.map((impact) => (
              <span key={impact} className="pt-1 text-center text-xs tabular-nums text-muted-foreground">{impact}</span>
            ))}
          </div>
          <p className="pt-1 text-center text-xs text-muted-foreground">{copy.impact}</p>
        </div>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label={copy.heatmap}>
        {RISK_LEVELS.map((level) => (
          <li key={level} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('size-3 rounded-sm border border-border', LEVEL_FILL[level])} />
            {copy.level[level]}
          </li>
        ))}
      </ul>
    </section>
  )
}
