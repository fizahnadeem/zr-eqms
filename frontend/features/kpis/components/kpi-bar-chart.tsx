export interface BarChartItem {
  key: string
  label: string
  value: number
  display: string
}

export function KpiBarChart({ items, max }: { items: BarChartItem[]; max: number }) {
  const scale = max > 0 ? max : 1

  return (
    <div className="flex h-56 items-end gap-3">
      {items.map((item) => (
        <div key={item.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
          <span className="text-xs font-medium tabular-nums text-foreground">{item.display}</span>
          <div
            aria-hidden="true"
            className="w-full max-w-12 rounded-t-md bg-primary"
            style={{ height: `${Math.max((item.value / scale) * 100, 2)}%` }}
          />
          <span className="text-center text-xs text-pretty text-muted-foreground">{item.label}</span>
        </div>
      ))}
    </div>
  )
}
