'use client'

import { Button } from '@/components/ui/button'
import { AssistantSources } from '@/features/assistant/components/assistant-sources'
import type { AssistantReply } from '@/features/assistant/types'
import { useI18n } from '@/lib/i18n/i18n-context'

interface AiSuggestionProps {
  reply: AssistantReply
  /** Puts the text in the editor. Nothing is saved: the person saves it themselves. */
  onUse: (text: string) => void
  useLabel?: string
  onDiscard: () => void
}

/**
 * An AI suggestion (AI-4), clearly marked and never saved, approved or finalised by itself. A withheld or empty
 * suggestion explains why instead of showing text.
 */
export function AiSuggestion({ reply, onUse, useLabel, onDiscard }: AiSuggestionProps) {
  const { dict, format } = useI18n()
  const copy = dict.shell.assistant
  const usable = reply.status === 'drafted' && reply.text.length > 0
  const reason = reply.status === 'rejected' ? copy.rejectedDraft : copy.noEvidenceDraft

  return (
    <div role="region" aria-label={copy.suggestion} className="space-y-3 rounded-lg border border-dashed border-brand/50 bg-brand-subtle/40 p-4">
      <p className="text-xs font-medium tracking-wide text-brand uppercase">{copy.suggestion}</p>
      {usable ? (
        <>
          <p dir="auto" className="text-sm leading-relaxed whitespace-pre-line">
            {reply.text}
          </p>
          <AssistantSources sources={reply.sources} />
          {reply.dropped > 0 && <p className="text-xs text-muted-foreground">{format(copy.dropped, { count: reply.dropped })}</p>}
          <p className="text-xs text-muted-foreground">{copy.suggestionNote}</p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{reason}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {usable && (
          <Button type="button" size="sm" onClick={() => onUse(reply.text)}>
            {useLabel ?? copy.useText}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={onDiscard}>
          {copy.discard}
        </Button>
      </div>
    </div>
  )
}
