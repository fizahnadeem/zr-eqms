'use client'

import { Lock } from 'lucide-react'
import { useI18n } from '@/lib/i18n/i18n-context'

export function ReadOnlyNotice({ message }: { message?: string }) {
  const { dict } = useI18n()
  return (
    <div role="note" className="flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
      <Lock className="size-4 shrink-0" aria-hidden="true" />
      <span>{message ?? dict.shell.readOnlyNotice}</span>
    </div>
  )
}
