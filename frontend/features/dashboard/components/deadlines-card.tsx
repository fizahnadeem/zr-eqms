'use client'

import { CalendarClock, Plane } from 'lucide-react'
import { StatusBadge } from '@/components/shared/status-badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { DeadlineEvent } from '@/features/dashboard/types'
import { today } from '@/lib/clock'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

export function DeadlinesCard({ deadlines }: { deadlines: DeadlineEvent[] }) {
  const { dict, locale } = useI18n()
  const copy = dict.dashboard.deadlines
  const upcoming = deadlines.filter((event) => event.date >= today()).sort((a, b) => a.date.localeCompare(b.date))

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent>
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <ol className="divide-y divide-border">
            {upcoming.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{event.title}</p>
                  <time dateTime={event.date} className="text-xs text-muted-foreground tabular-nums">
                    {formatDate(event.date, locale)}
                  </time>
                </div>
                <StatusBadge tone={event.kind === 'visit' ? 'brand' : 'neutral'} icon={event.kind === 'visit' ? Plane : CalendarClock}>
                  {event.kind === 'visit' ? copy.visit : copy.deadline}
                </StatusBadge>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
