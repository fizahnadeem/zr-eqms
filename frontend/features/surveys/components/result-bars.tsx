'use client'

import { useI18n } from '@/lib/i18n/i18n-context'

interface Bar {
  key: string
  label: string
  count: number
  percent: number
}

/** One horizontal bar per answer. The count and share are written out, so the bar is never the only signal. */
export function ResultBars({ bars }: { bars: Bar[] }) {
  const { format } = useI18n()
  return (
    <ul className="space-y-1.5">
      {bars.map((bar) => (
        <li key={bar.key} className="grid grid-cols-[minmax(4rem,8rem)_minmax(0,1fr)_5.5rem] items-center gap-3 text-sm">
          <span className="truncate">{bar.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span className="block h-full rounded-full bg-brand" style={{ width: `${bar.percent}%` }} />
          </span>
          <span className="text-end tabular-nums text-muted-foreground">{format('{count} ({percent}%)', { count: bar.count, percent: bar.percent })}</span>
        </li>
      ))}
    </ul>
  )
}
