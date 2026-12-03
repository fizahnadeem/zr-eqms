'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { EvidenceText as EvidenceTextData } from '@/features/evidence/types'
import { useI18n } from '@/lib/i18n/i18n-context'

interface EvidenceTextProps {
  code: string
  load: (code: string) => Promise<EvidenceTextData>
}

/** Live records: shows what the worker extracted (identifiers already removed), to check parsing and OCR. */
export function EvidenceText({ code, load }: EvidenceTextProps) {
  const { dict, format } = useI18n()
  const copy = dict.evidence.text
  const [state, setState] = useState<'hidden' | 'loading' | 'shown' | 'error'>('hidden')
  const [text, setText] = useState<EvidenceTextData | null>(null)

  async function toggle() {
    if (state === 'shown') return setState('hidden')
    setState('loading')
    try {
      setText(await load(code))
      setState('shown')
    } catch {
      setState('error')
    }
  }

  return (
    <section aria-labelledby="evidence-text-heading" className="space-y-3">
      <div className="space-y-1">
        <h3 id="evidence-text-heading" className="font-medium">
          {copy.title}
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
      </div>
      <Button size="sm" variant="outline" aria-expanded={state === 'shown'} onClick={() => void toggle()}>
        {state === 'shown' ? copy.hide : copy.show}
      </Button>
      {state === 'loading' && <p className="text-sm text-muted-foreground">{copy.loading}</p>}
      {state === 'error' && (
        <p role="alert" className="text-sm text-destructive">
          {copy.failed}
        </p>
      )}
      {state === 'shown' && text && (
        <div className="max-h-80 space-y-3 overflow-y-auto rounded-md border border-border bg-muted/40 p-3 text-sm">
          {text.pages.length === 0 ? (
            <p className="text-muted-foreground">{copy.empty}</p>
          ) : (
            text.pages.map((page, index) => (
              <div key={`${page.page ?? 'all'}-${index}`} className="space-y-1">
                {page.page !== null && (
                  <p className="text-xs font-medium text-muted-foreground">{format(copy.page, { page: page.page })}</p>
                )}
                {/* dir="auto" lets each block follow its own script: Arabic right-to-left, English left-to-right. */}
                <p dir="auto" className="whitespace-pre-wrap break-words leading-relaxed">
                  {page.text}
                </p>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  )
}
