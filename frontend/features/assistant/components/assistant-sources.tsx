'use client'

import { EvidenceLink } from '@/components/shared/evidence-link'
import type { AssistantSource } from '@/features/assistant/types'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Verified quotes, each one click from its evidence item. Quotes keep the document's own language and direction. */
export function AssistantSources({ sources }: { sources: AssistantSource[] }) {
  const { dict } = useI18n()
  if (sources.length === 0) return null
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-medium text-muted-foreground">{dict.shell.assistant.sources}</h4>
      <ul className="space-y-2">
        {sources.map((source) => (
          <li key={`${source.label}:${source.quote}`} className="space-y-1 rounded-md border border-border p-2">
            <EvidenceLink code={source.code} label={source.label.slice(source.code.length).trim() || undefined} />
            <blockquote dir="auto" className="border-s-2 border-border ps-2 text-xs leading-relaxed text-muted-foreground">
              {source.quote}
            </blockquote>
          </li>
        ))}
      </ul>
    </div>
  )
}
