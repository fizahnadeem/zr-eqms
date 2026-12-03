'use client'

import { AiSuggestionFrame } from '@/components/shared/ai-suggestion-frame'
import { EvidenceLink } from '@/components/shared/evidence-link'
import { Button } from '@/components/ui/button'
import type { AssistantExchange } from '@/features/assistant/data'
import { useI18n } from '@/lib/i18n/i18n-context'

interface AssistantAnswerProps {
  exchange: AssistantExchange
  onClear: () => void
}

export function AssistantAnswer({ exchange, onClear }: AssistantAnswerProps) {
  const { dict } = useI18n()
  return (
    <section aria-labelledby="assistant-answer-heading" className="space-y-4">
      <div className="space-y-2">
        <h3 id="assistant-answer-heading" className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {dict.shell.assistant.answerLabel}
        </h3>
        <AiSuggestionFrame label={dict.common.aiSuggestion}>
          <p className="text-sm leading-relaxed">{exchange.answer}</p>
        </AiSuggestionFrame>
      </div>
      <div className="space-y-2">
        <h4 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {dict.shell.assistant.sources}
        </h4>
        <ul className="flex flex-wrap gap-2">
          {exchange.citations.map((citation) => (
            <li key={citation.code}>
              <EvidenceLink code={citation.code} label={citation.label} />
            </li>
          ))}
        </ul>
      </div>
      <Button variant="ghost" size="sm" onClick={onClear}>
        {dict.shell.assistant.clear}
      </Button>
    </section>
  )
}
