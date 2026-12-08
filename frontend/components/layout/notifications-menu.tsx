'use client'

import { Bell } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useSession } from '@/features/auth/session-context'
import { expiryStateOf, pendingTagCount } from '@/features/evidence/utils'
import type { ApiNotification, NotificationItem } from '@/features/notifications/types'
import { readStorageKey, toNotificationItems, unreadItems } from '@/features/notifications/utils'
import { apiRequest } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { markNotificationsRead } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'

interface Notifications {
  /** Unread items only. */
  items: NotificationItem[]
  markAllRead: () => void
}

/** Demo mode (no session): computed from the client store, as before. */
function useDemoNotifications(): Notifications {
  const { dict, format, locale } = useI18n()
  const copy = dict.shell.topbar
  const evidence = useEqmsStore((state) => state.evidence)
  const read = useEqmsStore((state) => state.notificationsRead)

  const items: NotificationItem[] = evidence.flatMap((item) => {
    const state = expiryStateOf(item)
    if ((state !== 'expiring' && state !== 'expired') || !item.expiresOn) return []
    const template = state === 'expired' ? copy.notificationExpired : copy.notificationExpiring
    return [{ id: `exp-${item.id}`, href: `/evidence?id=${item.id}`, text: format(template, { code: item.id, title: item.title, date: formatDate(item.expiresOn, locale) }) }]
  })
  const pendingTags = evidence.reduce((sum, item) => sum + pendingTagCount(item), 0)
  if (pendingTags > 0) items.push({ id: 'tags', href: '/evidence', text: format(copy.notificationTags, { count: pendingTags }) })
  return { items: read ? [] : items, markAllRead: markNotificationsRead }
}

function storedReadIds(key: string): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/**
 * Signed in: computed by the API for this person (GET /v1/notifications), loaded when the page loads and again
 * each time the bell opens. Which items were read is kept in this browser, per person, by item id.
 */
function useLiveNotifications(userId: string, open: boolean): Notifications {
  const { dict, format, locale } = useI18n()
  const [all, setAll] = useState<ApiNotification[]>([])
  const [read, setRead] = useState<string[]>([])
  const key = readStorageKey(userId)

  const load = useCallback(async () => {
    try {
      const items = await apiRequest<ApiNotification[]>('/notifications')
      setAll(items)
      setRead(storedReadIds(key))
    } catch {
      // The bell is a convenience: on failure it keeps what it had, and the modules still show everything.
    }
  }, [key])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open || all.length === 0) void load()
    // Only on open (and the first render); a reload after every change of `all` would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, load])

  function markAllRead() {
    const ids = all.map((item) => item.id)
    window.localStorage.setItem(key, JSON.stringify(ids))
    setRead(ids)
  }

  return { items: toNotificationItems(unreadItems(all, read), dict.shell.topbar, format, locale), markAllRead }
}

function DemoNotificationsMenu() {
  const [open, setOpen] = useState(false)
  return <NotificationsPanel open={open} setOpen={setOpen} {...useDemoNotifications()} />
}

function LiveNotificationsMenu({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false)
  return <NotificationsPanel open={open} setOpen={setOpen} {...useLiveNotifications(userId, open)} />
}

export function NotificationsMenu() {
  const session = useSession()
  return session ? <LiveNotificationsMenu userId={session.userId} /> : <DemoNotificationsMenu />
}

interface PanelProps extends Notifications {
  open: boolean
  setOpen: (open: boolean | ((value: boolean) => boolean)) => void
}

function NotificationsPanel({ open, setOpen, items, markAllRead }: PanelProps) {
  const { dict } = useI18n()
  const panelId = useId()
  const containerRef = useRef<HTMLDivElement>(null)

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
  }, [open, setOpen])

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
        {items.length > 0 && <span className="absolute end-2 top-2 size-1.5 rounded-full bg-brand" aria-hidden="true" />}
      </Button>
      {open && (
        <section
          id={panelId}
          aria-label={dict.shell.topbar.notificationsTitle}
          className="absolute end-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium">{dict.shell.topbar.notificationsTitle}</h2>
            <Button variant="ghost" size="sm" onClick={markAllRead} disabled={items.length === 0}>
              {dict.shell.topbar.markAllRead}
            </Button>
          </div>
          {items.length === 0 ? (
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
