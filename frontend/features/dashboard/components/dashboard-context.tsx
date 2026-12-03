'use client'

import { useI18n } from '@/lib/i18n/i18n-context'
import { useEqmsStore } from '@/lib/store/eqms-store'

/** Shows which university, campus and cycle the dashboard reflects (from the top bar switchers). */
export function DashboardContext() {
  const { dict, format } = useI18n()
  const org = useEqmsStore((state) => state.org)
  return <p className="text-sm font-medium text-muted-foreground">{format(dict.dashboard.context, { ...org })}</p>
}
