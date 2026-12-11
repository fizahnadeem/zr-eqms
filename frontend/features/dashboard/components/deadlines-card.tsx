'use client'

import { CalendarClock, ClipboardCheck, FileClock, ListChecks, Plane } from 'lucide-react'
import Link from 'next/link'
import { StatusBadge } from '@/components/shared/status-badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { Deadline, DeadlineKind } from '@/features/dashboard/types'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

const ICONS = { audit: ClipboardCheck, visit: Plane, action: ListChecks, expiry: FileClock, survey: CalendarClock } as const

/** The next 90 days: audits and external visits, actions due, evidence expiring and surveys closing. */
export function DeadlinesCard({ deadlines }: { deadlines: Deadline[] }) {
  const { dict, locale } = useI18n()
  const copy = dict.dashboard.deadlines
  const labels: Record<DeadlineKind, string> = copy.kinds

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent>
        {deadlines.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <ol className="divide-y divide-border">
            {deadlines.map((event) => (
              <li key={`${event.kind}:${event.date}:${event.title}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <Link href={event.href} dir="auto" className="text-sm font-medium underline-offset-4 hover:underline">
                    {event.title}
                  </Link>
                  <p>
                    <time dateTime={event.date} className="text-xs text-muted-foreground tabular-nums">
                      {formatDate(event.date, locale)}
                    </time>
                  </p>
                </div>
                <StatusBadge tone={event.kind === 'visit' ? 'brand' : event.kind === 'expiry' ? 'warning' : 'neutral'} icon={ICONS[event.kind]}>
                  {labels[event.kind]}
                </StatusBadge>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
