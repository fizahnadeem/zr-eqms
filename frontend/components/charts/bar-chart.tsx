import { cn } from '@/lib/utils'

export interface BarDatum {
  key: string
  label: string
  value: number
}

interface BarChartProps {
  data: BarDatum[]
  /** Values are percentages on a fixed 0 to 100 scale. */
  target?: number
  targetLabel?: string
  caption: string
  valueHeader: string
  categoryHeader: string
  orientation?: 'vertical' | 'horizontal'
}

/**
 * Single-series percentage bar chart in plain HTML. One brand hue, no legend (the card title names the series),
 * direct value labels, a hover tooltip per bar, a dashed target rule and a screen-reader table view.
 */
export function BarChart({ data, target, targetLabel, caption, valueHeader, categoryHeader, orientation = 'vertical' }: BarChartProps) {
  const vertical = orientation === 'vertical'

  return (
    <figure className="space-y-2">
      <div aria-hidden="true" className={cn('relative', vertical ? 'flex h-44 items-end gap-2 border-b border-border' : 'space-y-3')}>
        {target !== undefined && vertical && (
          <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-muted-foreground/60" style={{ bottom: `${target}%` }}>
            {targetLabel && (
              <span className="absolute -top-5 end-0 bg-card px-1 text-[11px] text-muted-foreground">{targetLabel}</span>
            )}
          </div>
        )}
        {data.map((item) =>
          vertical ? (
            <div key={item.key} className="group relative flex h-full min-w-0 flex-1 items-end justify-center">
              <div className="relative w-full max-w-10 rounded-t-[4px] bg-brand transition-opacity group-hover:opacity-80" style={{ height: `${item.value}%` }}>
                <span className="absolute inset-x-0 bottom-full mb-1 text-center text-xs font-medium tabular-nums text-foreground">{item.value}%</span>
              </div>
              <span className="pointer-events-none absolute top-0 z-10 hidden rounded-md border border-border bg-popover px-2 py-1 text-xs whitespace-nowrap text-popover-foreground shadow-sm group-hover:block">
                {item.label}: {item.value}%
              </span>
            </div>
          ) : (
            <div key={item.key} className="group relative grid grid-cols-[6rem_1fr_3rem] items-center gap-0 text-sm">
              <span className="truncate pe-2 text-muted-foreground">{item.label}</span>
              <div className="relative h-3 rounded-full bg-muted">
                <div className="h-full rounded-e-[4px] bg-brand transition-opacity group-hover:opacity-80" style={{ width: `${item.value}%` }} />
                {target !== undefined && (
                  <span className="absolute -inset-y-1 w-0.5 bg-foreground/70" style={{ insetInlineStart: `${target}%` }} />
                )}
              </div>
              <span className="text-end tabular-nums">{item.value}%</span>
            </div>
          ),
        )}
      </div>
      {vertical && (
        <div aria-hidden="true" className="flex gap-2">
          {data.map((item) => (
            <span key={item.key} className="min-w-0 flex-1 truncate text-center text-xs text-muted-foreground">
              {item.label}
            </span>
          ))}
        </div>
      )}
      <table className="sr-only">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{categoryHeader}</th>
            <th scope="col">{valueHeader}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((item) => (
            <tr key={item.key}>
              <th scope="row">{item.label}</th>
              <td>{item.value}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!vertical && targetLabel && <figcaption className="text-xs text-muted-foreground">{targetLabel}</figcaption>}
    </figure>
  )
}
