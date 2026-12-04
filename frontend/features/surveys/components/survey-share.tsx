'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import type { Survey, SurveyStatus } from '../types'
import { SURVEY_STATUS_TONE } from '../utils'

interface SurveyShareProps {
  survey: Survey
  canEdit: boolean
  onStatus: (status: SurveyStatus) => Promise<void>
}

/** SUR-1: open the survey, share its link, close or reopen it. The link works only while the survey is open. */
export function SurveyShare({ survey, canEdit, onStatus }: SurveyShareProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.surveys.share
  const [busy, setBusy] = useState(false)
  const path = `/respond/${survey.token}`
  // Shown in full so a link selected by hand works when pasted elsewhere. Rendered only after the live data loads
  // in the browser, so window is always there; the guard keeps a server render safe.
  const link = typeof window === 'undefined' ? path : `${window.location.origin}${path}`

  async function change(status: SurveyStatus) {
    setBusy(true)
    try {
      await onStatus(status)
      toast.success(copy.changed[status])
    } catch {
      toast.error(copy.failed)
    } finally {
      setBusy(false)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      toast.success(copy.copied)
    } catch {
      toast.error(copy.copyFailed)
    }
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge tone={SURVEY_STATUS_TONE[survey.status]}>{dict.surveys.status[survey.status]}</StatusBadge>
        <p className="text-sm text-muted-foreground">
          {survey.closesOn ? format(copy.closesOn, { date: formatDate(survey.closesOn, locale) }) : copy.noCloseDate}
        </p>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">{copy.explain[survey.status]}</p>

      {survey.status !== 'draft' && (
        <div className="space-y-2">
          <Label htmlFor={`survey-link-${survey.id}`}>{copy.link}</Label>
          <div className="flex flex-wrap gap-2">
            <Input id={`survey-link-${survey.id}`} readOnly dir="ltr" value={link} className="min-w-0 flex-1 font-mono text-xs" />
            <Button type="button" variant="outline" onClick={() => void copyLink()}>
              {copy.copy}
            </Button>
            <a href={path} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center rounded-md px-3 text-sm underline-offset-4 hover:underline">
              {copy.open}
            </a>
          </div>
          <p className="text-xs text-muted-foreground">{copy.privacy}</p>
        </div>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          {survey.status === 'draft' && (
            <Button type="button" disabled={busy} onClick={() => void change('open')}>
              {copy.openSurvey}
            </Button>
          )}
          {survey.status === 'open' && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => void change('closed')}>
              {copy.closeSurvey}
            </Button>
          )}
          {survey.status === 'closed' && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => void change('open')}>
              {copy.reopenSurvey}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
