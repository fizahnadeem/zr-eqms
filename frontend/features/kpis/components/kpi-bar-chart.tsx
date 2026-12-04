'use client'

export interface BarChartItem {
  key: string
  label: string
  value: number
  display: string
  met: boolean
}

interface KpiBarChartProps {
  items: BarChartItem[]
  target: number
  targetLabel: string
  caption: string
}

/** One bar per period with a dashed target line. Every value is written above its bar; met or missed is also in
 * the table view (KpiTrends), so colour is never the only signal. */
export function KpiBarChart({ items, target, targetLabel, caption }: KpiBarChartProps) {
  const max = Math.max(target, ...items.map((item) => item.value)) * 1.1 || 1
  const targetBottom = `${(target / max) * 100}%`

  return (
    <figure className="space-y-2">
      <div className="relative flex h-56 items-end gap-3 border-b border-border" role="img" aria-label={caption}>
        <div className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-foreground/50" style={{ bottom: targetBottom }} aria-hidden="true">
          <span className="absolute -top-5 end-0 rounded bg-background px-1 text-xs text-muted-foreground">{targetLabel}</span>
        </div>
        {items.map((item) => (
          <div key={item.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className="text-xs font-medium tabular-nums">{item.display}</span>
            <div
              aria-hidden="true"
              className={item.met ? 'w-full max-w-10 rounded-t-[4px] bg-brand' : 'w-full max-w-10 rounded-t-[4px] bg-muted-foreground/40'}
              style={{ height: `${Math.max((item.value / max) * 100, 2)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-3">
        {items.map((item) => (
          <span key={item.key} className="min-w-0 flex-1 text-center text-xs text-pretty text-muted-foreground">
            {item.label}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  )
}
