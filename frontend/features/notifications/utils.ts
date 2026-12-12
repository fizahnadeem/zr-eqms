import type { ApiNotification, NotificationItem } from '@/features/notifications/types'
import { formatDate } from '@/lib/format'
import type { Dictionary } from '@/lib/i18n/en'
import type { Locale } from '@/lib/i18n/types'

type Format = (template: string, values: Record<string, string | number>) => string

/** Where each kind of notification leads. */
export function notificationHref(item: ApiNotification): string {
  switch (item.kind) {
    case 'evidenceExpiring':
    case 'evidenceExpired':
      return item.code ? `/evidence?id=${encodeURIComponent(item.code)}` : '/evidence'
    case 'tagsPending':
      return '/evidence'
    case 'actionOverdue':
      return item.target ? `/audits?finding=${encodeURIComponent(item.target)}` : '/audits'
    case 'meetingActionOverdue':
      return '/governance?tab=minutes'
    case 'policyReviewDue':
    case 'policyOverdue':
      return '/governance?tab=policies'
    case 'workflowWaiting':
      return '/governance?tab=workflows'
  }
}

/** The API's items as sentences in the reader's language. */
export function toNotificationItems(
  items: ApiNotification[],
  copy: Dictionary['shell']['topbar'],
  format: Format,
  locale: Locale,
): NotificationItem[] {
  const templates = {
    evidenceExpiring: copy.notificationExpiring,
    evidenceExpired: copy.notificationExpired,
    tagsPending: copy.notificationTags,
    actionOverdue: copy.notificationActionOverdue,
    meetingActionOverdue: copy.notificationMeetingActionOverdue,
    policyReviewDue: copy.notificationPolicyReviewDue,
    policyOverdue: copy.notificationPolicyOverdue,
    workflowWaiting: copy.notificationWorkflowWaiting,
  }
  return items.map((item) => ({
    id: item.id,
    href: notificationHref(item),
    text: format(templates[item.kind], {
      code: item.code ?? '',
      title: item.title ?? '',
      date: item.date ? formatDate(item.date, locale) : '',
      count: item.count ?? 0,
    }),
  }))
}

/** Items not yet marked read. Read ids no longer listed are dropped, so the stored list stays small. */
export function unreadItems<T extends { id: string }>(items: T[], read: readonly string[]): T[] {
  const seen = new Set(read)
  return items.filter((item) => !seen.has(item.id))
}

export function readStorageKey(userId: string): string {
  return `eqms.notifications.read.${userId}`
}
