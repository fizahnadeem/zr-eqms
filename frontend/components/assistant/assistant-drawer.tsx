'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ASSISTANT_EXCHANGES } from '@/features/assistant/data'
import { useI18n } from '@/lib/i18n/i18n-context'
import { AssistantAnswer } from './assistant-answer'

interface AssistantDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function AssistantDrawer({ open, onOpenChange }: AssistantDrawerProps) {
  const { dict, dir } = useI18n()
  const [activeId, setActiveId] = useState<string | null>(null)
  const active = ASSISTANT_EXCHANGES.find((exchange) => exchange.id === activeId) ?? null

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={dir === 'rtl' ? 'left' : 'right'} className="flex w-full flex-col gap-0 p-0 sm:max-w-[400px]">
        <SheetHeader className="border-b border-border p-4">
          <SheetTitle>{dict.shell.assistant.title}</SheetTitle>
          <SheetDescription>{dict.shell.assistant.description}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-6 overflow-y-auto p-4">
          <section aria-labelledby="assistant-suggested">
            <h3 id="assistant-suggested" className="mb-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">
              {dict.shell.assistant.suggested}
            </h3>
            <ul className="space-y-2">
              {ASSISTANT_EXCHANGES.map((exchange) => (
                <li key={exchange.id}>
                  <Button
                    variant="outline"
                    aria-pressed={exchange.id === activeId}
                    onClick={() => setActiveId(exchange.id)}
                    className="h-auto w-full justify-start py-2 text-start font-normal whitespace-normal"
                  >
                    {exchange.question}
                  </Button>
                </li>
              ))}
            </ul>
          </section>

          {active ? (
            <AssistantAnswer exchange={active} onClear={() => setActiveId(null)} />
          ) : (
            <p className="text-sm text-muted-foreground">{dict.shell.assistant.emptyPrompt}</p>
          )}
        </div>

        <p className="border-t border-border p-4 text-xs text-muted-foreground">{dict.shell.assistant.draftNotice}</p>
      </SheetContent>
    </Sheet>
  )
}
