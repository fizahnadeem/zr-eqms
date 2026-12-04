'use client'

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useI18n } from '@/lib/i18n/i18n-context'

interface AssistantDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * The AI assistant (AI-4, phase 8). It will answer from the university's own evidence and cite its sources; until
 * then the drawer says so, rather than showing invented answers.
 */
export function AssistantDrawer({ open, onOpenChange }: AssistantDrawerProps) {
  const { dict, dir } = useI18n()

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={dir === 'rtl' ? 'left' : 'right'} className="flex w-full flex-col gap-0 p-0 sm:max-w-[400px]">
        <SheetHeader className="border-b border-border p-4">
          <SheetTitle>{dict.shell.assistant.title}</SheetTitle>
          <SheetDescription>{dict.shell.assistant.description}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4">
          <p className="text-sm leading-relaxed text-muted-foreground">{dict.shell.assistant.unavailable}</p>
        </div>
        <p className="border-t border-border p-4 text-xs text-muted-foreground">{dict.shell.assistant.draftNotice}</p>
      </SheetContent>
    </Sheet>
  )
}
