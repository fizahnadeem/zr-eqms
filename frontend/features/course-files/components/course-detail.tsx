'use client'

import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { draftWithAi } from '@/features/assistant/api'
import { useSession } from '@/features/auth/session-context'
import { usePlan } from '@/features/auth/use-plan'
import { CourseChecklist } from '@/features/course-files/components/course-checklist'
import { REPORT_TONE } from '@/features/course-files/components/course-list'
import { CourseOutcomesTable } from '@/features/course-files/components/course-outcomes-table'
import { CourseReport } from '@/features/course-files/components/course-report'
import { ReopenFileDialog } from '@/features/course-files/components/reopen-file-dialog'
import { useCourseFile } from '@/features/course-files/use-course-files'
import { formatDate } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

interface CourseDetailProps {
  courseId: string
  onBack: () => void
}

export function CourseDetail({ courseId, onBack }: CourseDetailProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.courseFiles.detail
  const { canEdit, canApprove } = usePermissions()
  const data = useCourseFile(courseId)
  const live = useSession() !== null
  const { has } = usePlan()
  const { file } = data
  const [reopening, setReopening] = useState(false)
  const back = (
    <Button variant="outline" size="sm" onClick={onBack}>
      {copy.back}
    </Button>
  )

  if (data.state === 'notFound') {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState title={dict.courseFiles.notFound} />
      </div>
    )
  }
  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (!file) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }

  const approved = file.reportStatus === 'approved'

  async function toggle(key: string, done: boolean) {
    try {
      await data.setItem(key, done)
    } catch {
      toast.error(copy.changeFailed)
    }
  }

  return (
    <div className="space-y-4">
      {!canEdit && <ReadOnlyNotice message={copy.readOnly} />}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-mono text-xs text-muted-foreground">{`${file.code} · ${file.term} · ${file.program}`}</p>
              <CardTitle className="text-balance">{file.title}</CardTitle>
              <CardDescription>{file.instructor}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={REPORT_TONE[file.reportStatus]}>{dict.courseFiles.status[file.reportStatus]}</StatusBadge>
              <Link href={`/course-files/${file.id}/print`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {copy.print}
              </Link>
              {back}
            </div>
          </div>
          {approved && file.approvedBy && file.approvedAt && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="text-sm text-muted-foreground">
                {format(copy.approvedBy, { name: file.approvedBy, date: formatDate(file.approvedAt.slice(0, 10), locale) })}
              </p>
              {canApprove && live && (
                <Button type="button" variant="outline" size="sm" onClick={() => setReopening(true)}>
                  {copy.reopen}
                </Button>
              )}
            </div>
          )}
          {!approved && file.reopenedBy && file.reopenedAt && (
            <p className="rounded-md border border-border bg-muted/40 p-2 text-sm text-muted-foreground">
              {format(copy.reopenedBy, { name: file.reopenedBy, date: formatDate(file.reopenedAt.slice(0, 10), locale), note: file.reopenNote ?? '' })}
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-8">
          <CourseChecklist
            file={file}
            disabled={approved || !canEdit}
            onToggle={(key, done) => void toggle(key, done)}
            onEvidence={live ? data.setEvidence : undefined}
          />
          <CourseOutcomesTable outcomes={file.outcomes} />
          <CourseReport
            key={`${file.reportStatus}:${file.narrative.length}`}
            file={file}
            canEdit={canEdit}
            canApprove={canApprove}
            onDraft={() => data.draftReport(locale)}
            onSuggest={live && has('ai') ? () => draftWithAi({ kind: 'courseReport', courseId, locale: locale === 'ar' ? 'ar' : 'en' }) : undefined}
            onSave={data.saveReport}
            onApprove={data.approve}
          />
        </CardContent>
      </Card>
      {reopening && <ReopenFileDialog onOpenChange={setReopening} onReopen={data.reopen} />}
    </div>
  )
}
