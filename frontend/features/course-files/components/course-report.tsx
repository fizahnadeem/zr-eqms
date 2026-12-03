'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { AiSuggestionFrame } from '@/components/shared/ai-suggestion-frame'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { CourseFile } from '@/features/course-files/types'
import { draftCourseReport, requiredItemsRemaining } from '@/features/course-files/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

interface CourseReportProps {
  course: CourseFile
  canEdit: boolean
  canApprove: boolean
  onChange: (next: CourseFile) => void
}

export function CourseReport({ course, canEdit, canApprove, onChange }: CourseReportProps) {
  const { dict } = useI18n()
  const copy = dict.courseFiles.detail
  const [narrative, setNarrative] = useState(course.report.narrative)
  const approved = course.report.status === 'approved'
  const remaining = requiredItemsRemaining(course)
  const isDirty = narrative !== course.report.narrative
  const mayApprove = canApprove && course.report.status === 'drafted' && remaining === 0 && narrative.trim().length > 0

  function handleDraft() {
    const report = draftCourseReport(course)
    setNarrative(report.narrative)
    onChange({ ...course, report })
  }

  function handleSave() {
    onChange({ ...course, report: { ...course.report, narrative, status: 'drafted' } })
    toast.success(copy.reportSaved)
  }

  function handleApprove() {
    onChange({ ...course, report: { ...course.report, narrative, status: 'approved' } })
    toast.success(copy.reportApproved)
  }

  const editor = (
    <>
      <label htmlFor="course-report-narrative" className="sr-only">
        {copy.report}
      </label>
      <Textarea
        id="course-report-narrative"
        value={narrative}
        readOnly={approved || !canEdit}
        rows={7}
        placeholder={copy.reportPlaceholder}
        onChange={(event) => setNarrative(event.target.value)}
      />
      {course.report.sources.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {copy.sources}: {course.report.sources.join(', ')}
        </p>
      )}
    </>
  )

  return (
    <section aria-labelledby="course-report-heading" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 id="course-report-heading" className="font-medium">
            {copy.report}
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.reportDescription}</p>
        </div>
        {approved && <StatusBadge tone="success">{copy.reportApproved}</StatusBadge>}
      </div>

      {course.report.status === 'drafted' ? (
        <AiSuggestionFrame label={dict.common.aiSuggestion}>
          {editor}
          <p className="text-sm text-muted-foreground">{copy.reportDrafted}</p>
        </AiSuggestionFrame>
      ) : (
        editor
      )}

      {!approved && remaining > 0 && <p className="text-sm text-muted-foreground">{copy.blocked}</p>}
      {!approved && canEdit && !canApprove && <p className="text-sm text-muted-foreground">{copy.approverOnly}</p>}

      {!approved && canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={handleDraft}>
            {copy.draftReport}
          </Button>
          <Button variant="outline" disabled={!isDirty || narrative.trim().length === 0} onClick={handleSave}>
            {copy.saveReport}
          </Button>
          <Button disabled={!mayApprove} onClick={handleApprove}>
            {copy.approveReport}
          </Button>
        </div>
      )}
    </section>
  )
}
