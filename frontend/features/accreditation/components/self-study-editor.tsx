'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { EvidenceLink } from '@/components/shared/evidence-link'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SelfStudySectionList } from '@/features/accreditation/components/self-study-section-list'
import { citationCodes, countWords } from '@/features/accreditation/self-study'
import type { Criterion } from '@/features/accreditation/types'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'
import { saveSection } from '@/lib/store/actions'
import { useEqmsStore } from '@/lib/store/eqms-store'

export function SelfStudyEditor({ criteria }: { criteria: Criterion[] }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.accreditation.selfStudy
  const { canEdit, canApprove } = usePermissions()
  const sections = useEqmsStore((state) => state.sections)
  const [selectedKey, setSelectedKey] = useState(criteria[0]?.id ?? '')
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const criterion = criteria.find((item) => item.id === selectedKey)
  if (!criterion) return null

  const stored = sections[selectedKey]
  const content = drafts[selectedKey] ?? stored?.content ?? ''
  const isDirty = drafts[selectedKey] !== undefined && drafts[selectedKey] !== stored?.content
  const citations = citationCodes(content)

  function save(approve: boolean) {
    saveSection(selectedKey, content, approve)
    setDrafts((current) => {
      const next = { ...current }
      delete next[selectedKey]
      return next
    })
    toast.success(approve ? copy.approvedNotice : copy.saved)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <SelfStudySectionList criteria={criteria} sections={sections} selectedKey={selectedKey} onSelect={setSelectedKey} />

      <div className="max-w-3xl space-y-5">
        <div className="space-y-1">
          <h3 className="font-medium">{criterion.title}</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
        </div>
        {!canEdit && <ReadOnlyNotice message={copy.editReadOnly} />}

        <div className="space-y-2">
          <Label htmlFor="self-study-content">{copy.content}</Label>
          <Textarea
            id="self-study-content"
            value={content}
            readOnly={!canEdit}
            onChange={(event) => setDrafts((current) => ({ ...current, [selectedKey]: event.target.value }))}
            placeholder={copy.placeholder}
            rows={10}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{format(copy.wordCount, { count: countWords(content) })}</span>
            {stored && <span>{format(copy.updatedAt, { date: formatDate(stored.updatedAt, locale) })}</span>}
          </div>
        </div>

        <div className="space-y-2">
          <h4 className="text-sm font-medium">{copy.citations}</h4>
          {citations.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {citations.map((code) => (
                <li key={code}>
                  <EvidenceLink code={code} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{copy.noCitations}</p>
          )}
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => save(false)} disabled={!isDirty}>
              {copy.saveDraft}
            </Button>
            <Button
              type="button"
              onClick={() => save(true)}
              disabled={!canApprove || content.trim().length === 0 || (stored?.status === 'approved' && !isDirty)}
            >
              {copy.approve}
            </Button>
          </div>
        )}
        {canEdit && !canApprove && <p className="text-sm text-muted-foreground">{copy.readOnly}</p>}
      </div>
    </div>
  )
}
