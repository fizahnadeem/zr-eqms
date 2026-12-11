'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { assistantErrorKey } from '@/features/assistant/api'
import { AiSuggestion } from '@/features/assistant/components/ai-suggestion'
import type { AssistantReply } from '@/features/assistant/types'
import type { CourseFileDetail, ReportDraft } from '@/features/course-files/types'
import { useI18n } from '@/lib/i18n/i18n-context'

interface CourseReportProps {
  file: CourseFileDetail
  canEdit: boolean
  canApprove: boolean
  onDraft: () => Promise<ReportDraft>
  /** AI-4: a narrative written by the model from the same figures. Absent when the plan has no AI. */
  onSuggest?: () => Promise<AssistantReply>
  onSave: (narrative: string, sources: string[]) => Promise<void>
  onApprove: () => Promise<void>
}

/**
 * CRS-1 report. The draft is built on the server from the course's attainment figures (no language model) and is
 * only a starting point: it is stored when the editor saves it, and approval needs the saved text.
 */
export function CourseReport({ file, canEdit, canApprove, onDraft, onSuggest, onSave, onApprove }: CourseReportProps) {
  const { dict } = useI18n()
  const copy = dict.courseFiles.detail
  const ai = dict.shell.assistant
  const [suggestion, setSuggestion] = useState<AssistantReply | null>(null)
  const [narrative, setNarrative] = useState(file.narrative)
  const [sources, setSources] = useState(file.sources)
  const [generated, setGenerated] = useState(false)
  const [busy, setBusy] = useState(false)
  const approved = file.reportStatus === 'approved'
  const editable = canEdit && !approved
  const dirty = narrative !== file.narrative
  const mayApprove = canApprove && !approved && !dirty && file.reportStatus === 'drafted' && file.requiredRemaining === 0

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true)
    try {
      await action()
      if (success) toast.success(success)
    } catch {
      toast.error(copy.changeFailed)
    } finally {
      setBusy(false)
    }
  }

  const draft = () =>
    run(async () => {
      const result = await onDraft()
      setNarrative(result.narrative)
      setSources(result.sources)
      setGenerated(true)
    })

  async function suggest() {
    if (!onSuggest) return
    setBusy(true)
    try {
      setSuggestion(await onSuggest())
    } catch (failure) {
      const key = assistantErrorKey(failure)
      toast.error(key === 'noMarks' ? ai.noMarks : key === 'rateLimited' ? ai.rateLimited : key === 'timeout' ? ai.timeout : ai.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="course-report-heading" className="space-y-3">
      <div className="space-y-1">
        <h3 id="course-report-heading" className="font-medium">
          {copy.report}
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.reportDescription}</p>
      </div>
      <div className={generated ? 'space-y-2 rounded-lg border border-dashed border-brand/50 bg-brand-subtle/40 p-4' : 'space-y-2'}>
        {generated && <p className="text-xs font-medium tracking-wide text-brand uppercase">{copy.generatedLabel}</p>}
        <label htmlFor="course-report-narrative" className="sr-only">
          {copy.report}
        </label>
        <Textarea
          id="course-report-narrative"
          value={narrative}
          readOnly={!editable || busy}
          rows={10}
          placeholder={copy.reportPlaceholder}
          onChange={(event) => setNarrative(event.target.value)}
        />
        {generated && dirty && <p className="text-sm text-muted-foreground">{copy.draftReady}</p>}
        {sources.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {copy.sources}: {sources.join(', ')}
          </p>
        )}
      </div>

      {suggestion && (
        <AiSuggestion
          reply={suggestion}
          onUse={(text) => {
            setNarrative(text)
            setSuggestion(null)
          }}
          onDiscard={() => setSuggestion(null)}
        />
      )}

      {approved && <p className="text-sm text-muted-foreground">{copy.locked}</p>}
      {!approved && (file.requiredRemaining > 0 || file.reportStatus !== 'drafted') && (
        <p className="text-sm text-muted-foreground">{copy.blocked}</p>
      )}
      {!approved && canEdit && !canApprove && <p className="text-sm text-muted-foreground">{copy.approverOnly}</p>}

      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void draft()}>
            {busy ? copy.drafting : copy.draftReport}
          </Button>
          {onSuggest && (
            <Button variant="outline" disabled={busy} onClick={() => void suggest()}>
              {ai.suggest}
            </Button>
          )}
          <Button variant="outline" disabled={busy || !dirty} onClick={() => void run(() => onSave(narrative, sources), copy.reportSaved)}>
            {copy.saveReport}
          </Button>
          {canApprove && (
            <Button disabled={busy || !mayApprove} onClick={() => void run(onApprove, copy.reportApproved)}>
              {copy.approveReport}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
