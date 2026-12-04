'use client'

import { Bell } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { expiryStateOf, pendingTagCount } from '@/features/evidence/utils'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { markNotificationsRead } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'

interface NotificationItem {
  id: string
  text: string
  href: string
}

function useNotifications(): NotificationItem[] {
  const { dict, format, locale } = useI18n()
  const copy = dict.shell.topbar
  const evidence = useEqmsStore((state) => state.evidence)

  const items: NotificationItem[] = evidence.flatMap((item) => {
    const state = expiryStateOf(item)
    if ((state !== 'expiring' && state !== 'expired') || !item.expiresOn) return []
    const template = state === 'expired' ? copy.notificationExpired : copy.notificationExpiring
    return [{ id: `exp-${item.id}`, href: `/evidence?id=${item.id}`, text: format(template, { code: item.id, title: item.title, date: formatDate(item.expiresOn, locale) }) }]
  })
  const pendingTags = evidence.reduce((sum, item) => sum + pendingTagCount(item), 0)
  if (pendingTags > 0) items.push({ id: 'tags', href: '/evidence', text: format(copy.notificationTags, { count: pendingTags }) })
  return items
}

export function NotificationsMenu() {
  const { dict } = useI18n()
  const panelId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const read = useEqmsStore((state) => state.notificationsRead)
  const items = useNotifications()

  useEffect(() => {
    if (!open) return
    function close(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  return (
    <div className="relative" ref={containerRef}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={dict.shell.topbar.notifications}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="relative"
      >
        <Bell className="size-4" aria-hidden="true" />
        {!read && items.length > 0 && <span className="absolute end-2 top-2 size-1.5 rounded-full bg-brand" aria-hidden="true" />}
      </Button>
      {open && (
        <section
          id={panelId}
          aria-label={dict.shell.topbar.notificationsTitle}
          className="absolute end-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium">{dict.shell.topbar.notificationsTitle}</h2>
            <Button variant="ghost" size="sm" onClick={markNotificationsRead} disabled={read}>
              {dict.shell.topbar.markAllRead}
            </Button>
          </div>
          {read || items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{dict.shell.topbar.noNotifications}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {items.map((item) => (
                <li key={item.id} className="leading-relaxed">
                  <Link href={item.href} onClick={() => setOpen(false)} className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                    {item.text}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
