/** Matches api/app/schemas/notifications.py. Computed by the API for the signed-in person. */
export type NotificationKind =
  | 'evidenceExpiring'
  | 'evidenceExpired'
  | 'tagsPending'
  | 'actionOverdue'
  | 'meetingActionOverdue'
  | 'policyReviewDue'
  | 'policyOverdue'
  | 'workflowWaiting'

export interface ApiNotification {
  /** Stable while what it is about stays the same; the bell remembers read ids per person. */
  id: string
  kind: NotificationKind
  code: string | null
  title: string | null
  date: string | null
  count: number | null
  /** The id the item links to (a finding's id for an overdue action). */
  target: string | null
}

/** What the bell shows: a sentence and where it leads. */
export interface NotificationItem {
  id: string
  text: string
  href: string
}
