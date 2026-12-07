import { expect, test } from '@playwright/test'
import type { ApiNotification } from '../../features/notifications/types'
import { notificationHref, readStorageKey, toNotificationItems, unreadItems } from '../../features/notifications/utils'
import { en } from '../../lib/i18n/en'
import { interpolate } from '../../lib/i18n/dictionaries'

const base = { code: null, title: null, date: null, count: null, target: null }
const ITEMS: ApiNotification[] = [
  { ...base, id: 'evidenceExpired:EV-001:2026-11-30', kind: 'evidenceExpired', code: 'EV-001', title: 'Old licence', date: '2026-11-30' },
  { ...base, id: 'tagsPending:3', kind: 'tagsPending', count: 3 },
  { ...base, id: 'actionOverdue:a1:2026-11-01', kind: 'actionOverdue', code: 'F-001', title: 'Extra tutorials', date: '2026-11-01', target: 'f-1' },
]

test.describe('notifications from the API (the bell, signed in)', () => {
  test('each kind becomes a sentence that links to its record', () => {
    const items = toNotificationItems(ITEMS, en.shell.topbar, interpolate, 'en')
    expect(items.map((item) => item.href)).toEqual(['/evidence?id=EV-001', '/evidence', '/audits?finding=f-1'])
    expect(items[0].text).toContain('EV-001 Old licence expired on')
    expect(items[1].text).toBe('3 AI tag suggestions are waiting for review.')
    expect(items[2].text).toContain('F-001: Extra tutorials was due on')
  })

  test('read ids hide items until what they are about changes', () => {
    expect(unreadItems(ITEMS, ['tagsPending:3']).map((item) => item.id)).toEqual([ITEMS[0].id, ITEMS[2].id])
    // A fourth suggestion makes a new id, so the count shows again.
    const more = [{ ...ITEMS[1], id: 'tagsPending:4', count: 4 }]
    expect(unreadItems(more, ['tagsPending:3'])).toHaveLength(1)
    expect(readStorageKey('u-1')).toBe('eqms.notifications.read.u-1')
  })

  test('an item without a target still links to its module', () => {
    expect(notificationHref({ ...base, id: 'x', kind: 'actionOverdue' })).toBe('/audits')
    expect(notificationHref({ ...base, id: 'y', kind: 'evidenceExpiring' })).toBe('/evidence')
  })
})
