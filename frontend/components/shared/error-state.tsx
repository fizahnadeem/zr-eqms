'use client'

import { Button } from '@/components/ui/button'
import { useI18n } from '@/lib/i18n/i18n-context'

interface ErrorStateProps {
  onRetry: () => void
}

export function ErrorState({ onRetry }: ErrorStateProps) {
  const { dict } = useI18n()
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-lg border border-destructive/30 px-6 py-10 text-center">
      <p className="font-medium">{dict.common.errorTitle}</p>
      <p className="max-w-md text-sm text-muted-foreground">{dict.common.errorBody}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {dict.common.retry}
      </Button>
    </div>
  )
}
