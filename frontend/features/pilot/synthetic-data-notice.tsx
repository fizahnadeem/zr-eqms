'use client'

import { ShieldAlert } from 'lucide-react'
import { useSession } from '@/features/auth/session-context'
import { useI18n } from '@/lib/i18n/i18n-context'

/**
 * Phase 9 legal gate, where records come in (evidence upload, marks import): until the university is approved for
 * real data, say plainly that only synthetic records belong here. Renders nothing once approved.
 */
export function SyntheticDataNotice() {
  const { dict } = useI18n()
  const session = useSession()
  if (session?.dataMode === 'real') return null
  return (
    <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-subtle px-3 py-2 text-xs leading-relaxed" data-testid="synthetic-data-notice">
      <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{dict.shell.notices.syntheticUpload}</span>
    </p>
  )
}
