'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { ErrorState } from '@/components/shared/error-state'
import { EvidenceLink } from '@/components/shared/evidence-link'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { draftWithAi, assistantErrorKey } from '@/features/assistant/api'
import { AiSuggestion } from '@/features/assistant/components/ai-suggestion'
import type { AssistantReply } from '@/features/assistant/types'
import { usePlan } from '@/features/auth/use-plan'
import { SelfStudySectionList } from '@/features/accreditation/components/self-study-section-list'
import type { LiveCriterion } from '@/features/accreditation/live-types'
import { citationCodes, countWords } from '@/features/accreditation/self-study'
import { useSelfStudy } from '@/features/accreditation/use-self-study'
import { ApiError } from '@/lib/api/browser-client'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

/** ACC-3: the narrative for each criterion, citing evidence by code. Editors save drafts; approvers approve. */
export function SelfStudyEditor({ frameworkId, criteria }: { frameworkId: string; criteria: LiveCriterion[] }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.accreditation.selfStudy
  const { canEdit, canApprove } = usePermissions()
  const [selectedId, setSelectedId] = useState(criteria[0]?.id ?? '')
  const study = useSelfStudy(frameworkId, selectedId || null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const { has } = usePlan()
  const [suggestion, setSuggestion] = useState<{ criterionId: string; reply: AssistantReply } | null>(null)
  const [suggesting, setSuggesting] = useState(false)

  const criterion = criteria.find((item) => item.id === selectedId)
  if (!criterion) return null
  if (study.failed) return <ErrorState onRetry={() => void study.reload()} />
  const section = study.section?.criterionId === selectedId ? study.section : null
  const stored = section?.content ?? ''
  const content = drafts[selectedId] ?? stored
  const dirty = content.trim() !== stored
  const cited = citationCodes(content)

  async function suggest() {
    setSuggesting(true)
    try {
      const reply = await draftWithAi({ kind: 'selfStudy', criterionId: selectedId, locale: locale === 'ar' ? 'ar' : 'en' })
      setSuggestion({ criterionId: selectedId, reply })
    } catch (failure) {
      const key = assistantErrorKey(failure)
      toast.error(key === 'rateLimited' ? dict.shell.assistant.rateLimited : key === 'timeout' ? dict.shell.assistant.timeout : dict.shell.assistant.failed)
    } finally {
      setSuggesting(false)
    }
  }

  /** Adds the suggestion to the editor only: the person still reads, edits and saves it. */
  function applySuggestion(text: string) {
    setDrafts((current) => ({ ...current, [selectedId]: content.trim() ? `${content.trimEnd()}\n\n${text}` : text }))
    setSuggestion(null)
  }

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true)
    try {
      await action()
      setDrafts((current) => {
        const next = { ...current }
        delete next[selectedId]
        return next
      })
      toast.success(done)
    } catch (failure) {
      toast.error(failure instanceof ApiError && failure.code === 'citation_missing' ? copy.citationMissing : copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <SelfStudySectionList criteria={criteria} summaries={study.summaries} selectedId={selectedId} onSelect={setSelectedId} />
      <div className="max-w-3xl space-y-5" aria-busy={!section || undefined}>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{`${criterion.code} · ${criterion.title}`}</h3>
            {section && section.status !== 'empty' && (
              <StatusBadge tone={section.status === 'approved' ? 'success' : 'neutral'}>
                {section.status === 'approved' ? copy.statusApproved : copy.statusDraft}
              </StatusBadge>
            )}
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
        </div>
        {!canEdit && <ReadOnlyNotice message={copy.editReadOnly} />}
        <div className="space-y-2">
          <Label htmlFor="self-study-content">{copy.content}</Label>
          <Textarea
            id="self-study-content"
            value={content}
            readOnly={!canEdit || !section}
            maxLength={20000}
            onChange={(event) => setDrafts((current) => ({ ...current, [selectedId]: event.target.value }))}
            placeholder={copy.placeholder}
            rows={10}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{format(copy.wordCount, { count: countWords(content) })}</span>
            {section?.updatedAt && <span>{format(copy.updatedBy, { name: section.updatedBy ?? '', date: formatDate(section.updatedAt.slice(0, 10), locale) })}</span>}
          </div>
          {section?.status === 'approved' && section.approvedAt && (
            <p className="text-xs text-muted-foreground">{format(copy.approvedBy, { name: section.approvedBy ?? '', date: formatDate(section.approvedAt.slice(0, 10), locale) })}</p>
          )}
        </div>
        {suggestion?.criterionId === selectedId && (
          <AiSuggestion
            reply={suggestion.reply}
            useLabel={content.trim() ? dict.shell.assistant.appendText : dict.shell.assistant.useText}
            onUse={applySuggestion}
            onDiscard={() => setSuggestion(null)}
          />
        )}
        <div className="space-y-2">
          <h4 className="text-sm font-medium">{copy.citations}</h4>
          {cited.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {cited.map((code) => (
                <li key={code} className="flex items-center gap-1">
                  <EvidenceLink code={code} />
                  {!dirty && section?.missingCitations.includes(code) && <span className="text-xs text-destructive">{copy.notFound}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{copy.noCitations}</p>
          )}
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => void run(() => study.save(content), copy.saved)} disabled={busy || !dirty}>
              {copy.saveDraft}
            </Button>
            {has('ai') && section?.status !== 'approved' && (
              <Button type="button" variant="outline" onClick={() => void suggest()} disabled={busy || suggesting || !section}>
                {suggesting ? dict.shell.assistant.suggesting : dict.shell.assistant.suggest}
              </Button>
            )}
            {canApprove && (
              <Button
                type="button"
                onClick={() => void run(() => study.approve(), copy.approvedNotice)}
                disabled={busy || dirty || !section || section.status !== 'draft' || section.missingCitations.length > 0}
              >
                {copy.approve}
              </Button>
            )}
          </div>
        )}
        {canEdit && !canApprove && <p className="text-sm text-muted-foreground">{copy.readOnly}</p>}
        {canApprove && dirty && <p className="text-xs text-muted-foreground">{copy.saveBeforeApprove}</p>}
      </div>
    </div>
  )
}
