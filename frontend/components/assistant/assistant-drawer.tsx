'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { useSession } from '@/features/auth/session-context'
import { usePlan } from '@/features/auth/use-plan'
import { askAssistant } from '@/features/assistant/api'
import { assistantErrorText } from '@/features/assistant/error-text'
import { AssistantSources } from '@/features/assistant/components/assistant-sources'
import type { AssistantReply } from '@/features/assistant/types'
import { useI18n } from '@/lib/i18n/i18n-context'

/** The API's limit for a question (api/app/schemas/assistant.py AskIn); the hint shows from 80% of it. */
const MAX_QUESTION = 1000

interface AssistantDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

type View = { state: 'idle' } | { state: 'asking' } | { state: 'answer'; reply: AssistantReply } | { state: 'error'; message: string }

/**
 * The AI assistant (AI-4, phase 11). Answers come only from the evidence the person can see in their own university;
 * every quote is checked word for word against the stored text, and an answer with no checked quote is withheld.
 * Nothing asked or answered is stored (usage counts only). The demo workspace has no evidence to search.
 */
export function AssistantDrawer({ open, onOpenChange }: AssistantDrawerProps) {
  const { dict, dir, format, locale } = useI18n()
  const copy = dict.shell.assistant
  const live = useSession() !== null
  const { has } = usePlan()
  const [question, setQuestion] = useState('')
  const [view, setView] = useState<View>({ state: 'idle' })

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const asked = question.trim()
    if (asked.length < 3 || view.state === 'asking') return
    setView({ state: 'asking' })
    try {
      setView({ state: 'answer', reply: await askAssistant(asked, locale === 'ar' ? 'ar' : 'en') })
    } catch (failure) {
      setView({ state: 'error', message: assistantErrorText(failure, dict, locale, format) })
    }
  }

  const nearLimit = question.length >= MAX_QUESTION * 0.8

  let body: React.ReactNode
  if (!live) body = <p className="text-sm leading-relaxed text-muted-foreground">{copy.signedOut}</p>
  else if (!has('ai')) body = <p className="text-sm leading-relaxed text-muted-foreground">{copy.planRequired}</p>
  else
    body = (
      <div className="space-y-4">
        <form onSubmit={handleSubmit} className="space-y-2">
          <Label htmlFor="assistant-question">{copy.question}</Label>
          <Textarea
            id="assistant-question"
            dir="auto"
            value={question}
            maxLength={MAX_QUESTION}
            aria-describedby={nearLimit ? 'assistant-question-count' : undefined}
            rows={3}
            placeholder={copy.placeholder}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }}
          />
          {nearLimit && (
            <p id="assistant-question-count" className="text-xs text-muted-foreground">
              {format(dict.common.serverErrors.characters, { count: question.length, max: MAX_QUESTION })}
            </p>
          )}
          <Button type="submit" size="sm" disabled={view.state === 'asking' || question.trim().length < 3}>
            {view.state === 'asking' ? copy.asking : copy.ask}
          </Button>
        </form>
        <div aria-live="polite" aria-busy={view.state === 'asking' || undefined} className="space-y-3">
          {view.state === 'idle' && <p className="text-sm leading-relaxed text-muted-foreground">{copy.empty}</p>}
          {view.state === 'asking' && <p className="text-sm text-muted-foreground">{copy.asking}</p>}
          {view.state === 'error' && <p role="alert" className="text-sm text-destructive">{view.message}</p>}
          {view.state === 'answer' && view.reply.status === 'answered' && (
            <div className="space-y-3">
              <p className="text-xs font-medium tracking-wide text-brand uppercase">{copy.suggestion}</p>
              <p dir="auto" className="text-sm leading-relaxed whitespace-pre-line">
                {view.reply.text}
              </p>
              <AssistantSources sources={view.reply.sources} />
              <p className="text-xs text-muted-foreground">{copy.checkedNote}</p>
              {view.reply.dropped > 0 && <p className="text-xs text-muted-foreground">{format(copy.dropped, { count: view.reply.dropped })}</p>}
            </div>
          )}
          {view.state === 'answer' && view.reply.status !== 'answered' && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {view.reply.status === 'unsupported' ? copy.unsupported : copy.noEvidence}
            </p>
          )}
        </div>
      </div>
    )

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={dir === 'rtl' ? 'left' : 'right'} className="flex w-full flex-col gap-0 p-0 sm:max-w-[400px]">
        <SheetHeader className="border-b border-border p-4">
          <SheetTitle>{copy.title}</SheetTitle>
          <SheetDescription>{copy.description}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4">{body}</div>
        <p className="border-t border-border p-4 text-xs text-muted-foreground">{copy.draftNotice}</p>
      </SheetContent>
    </Sheet>
  )
}
