'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { PreviewView, Runs } from '@/features/moodle/components/moodle-course-results'
import { UploadCard } from '@/features/moodle/components/moodle-upload-card'
import { moodleErrorText, runErrorText } from '@/features/moodle/error-text'
import type { MoodleCourse, MoodlePreview, SyncRun } from '@/features/moodle/types'
import type { CourseOffering } from '@/features/outcomes/types'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Phase 11, slice 10: link a course to Moodle, preview and sync, or import Moodle's XML export and attendance. */
export function MoodleCoursePanel({ courses, disabled }: { courses: CourseOffering[]; disabled: boolean }) {
  const { dict } = useI18n()
  const copy = dict.moodle.course
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '')

  if (courses.length === 0) return <EmptyState title={copy.noCourses} />

  return (
    <div className="space-y-6" data-testid="moodle-course">
      <div className="max-w-sm">
        <FormField id="moodle-course" label={copy.course}>
          <NativeSelect id="moodle-course" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>{`${course.code} · ${course.term}`}</option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
      {courseId && <CourseMoodle key={courseId} courseId={courseId} disabled={disabled} />}
    </div>
  )
}

function CourseMoodle({ courseId, disabled }: { courseId: string; disabled: boolean }) {
  const { dict, format } = useI18n()
  const copy = dict.moodle.course
  // Faculty edit their course but may not choose where its marks come from: the API answers 403 (security review).
  const { canLinkMoodle } = usePermissions()
  const base = `/courses/${courseId}/moodle`
  const [status, setStatus] = useState<MoodleCourse | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [shortName, setShortName] = useState('')
  const [preview, setPreview] = useState<MoodlePreview | null>(null)
  const [message, setMessage] = useState<string>()
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setStatus(await apiRequest<MoodleCourse>(base))
      setState('ready')
    } catch {
      setState('error')
    }
  }, [base])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  if (state === 'error') return <ErrorState onRetry={() => void load()} />
  if (state === 'loading' || !status) return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  const explain = (failure: unknown, linking = false) => moodleErrorText(failure, dict, linking)

  async function act(action: () => Promise<void>, linking = false) {
    setBusy(true)
    setMessage(undefined)
    try {
      await action()
    } catch (failure) {
      setMessage(explain(failure, linking))
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function handleLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!shortName.trim()) return
    await act(async () => {
      setStatus(await apiRequest<MoodleCourse>(base, { method: 'PUT', body: { shortName: shortName.trim() } }))
      setShortName('')
      toast.success(copy.linked.replace('{name}', shortName.trim()))
    }, true)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>{copy.title}</CardTitle>
          <CardDescription>{copy.description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!status.connected ? (
            <p className="text-sm text-muted-foreground">{copy.notConnected}</p>
          ) : status.linked ? (
            <div className="space-y-3">
              <p className="text-sm">
                {format(copy.linked, { name: status.shortName })} <span className="text-muted-foreground">{format(copy.linkedBy, { name: status.linkedBy })}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={busy || disabled} onClick={() => void act(async () => setPreview(await apiRequest<MoodlePreview>(`${base}/preview`, { method: 'POST' })))}>
                  {copy.preview}
                </Button>
                <Button
                  type="button"
                  disabled={busy || disabled}
                  onClick={() =>
                    void act(async () => {
                      const run = await apiRequest<SyncRun>(`${base}/sync`, { method: 'POST' })
                      if (run.status === 'ok') toast.success(format(copy.synced, { rows: run.rows, students: run.students }))
                      else setMessage(runErrorText(run.errorCode, dict))
                      setPreview(null)
                      await load()
                    })
                  }
                >
                  {busy ? copy.syncing : copy.sync}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy || disabled}
                  onClick={() =>
                    void act(async () => {
                      await apiRequest(base, { method: 'DELETE' })
                      toast.success(copy.unlinked)
                      setPreview(null)
                      await load()
                    })
                  }
                >
                  {copy.unlink}
                </Button>
              </div>
            </div>
          ) : !canLinkMoodle ? (
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>{copy.notLinked}</p>
              <p>{copy.linkByReviewer}</p>
            </div>
          ) : (
            <form onSubmit={handleLink} noValidate className="flex flex-wrap items-end gap-3">
              <p className="w-full text-sm text-muted-foreground">{copy.notLinked}</p>
              <FormField id="moodle-short-name" label={copy.shortName} className="w-64">
                <Input id="moodle-short-name" dir="ltr" value={shortName} maxLength={255} onChange={(event) => setShortName(event.target.value)} />
              </FormField>
              <Button type="submit" disabled={busy || disabled || !shortName.trim()}>{copy.link}</Button>
            </form>
          )}
          {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
          {preview && <PreviewView preview={preview} />}
          <Runs runs={status.runs} />
        </CardContent>
      </Card>
      <UploadCard
        id="moodle-xml"
        title={copy.xmlTitle}
        description={copy.xmlDescription}
        label={copy.xmlFile}
        accept=".xml,text/xml,application/xml"
        submit={copy.xmlImport}
        disabled={disabled}
        onUpload={async (text) => {
          const run = await apiRequest<SyncRun>(`/courses/${courseId}/marks/moodle-xml`, { method: 'POST', body: { xml: text } })
          await load()
          if (run.status !== 'ok') throw new ApiError(422, run.errorCode ?? '')
          return format(copy.xmlImported, { rows: run.rows, students: run.students })
        }}
      />
      <UploadCard
        id="attendance"
        title={copy.attendanceTitle}
        description={copy.attendanceDescription}
        label={copy.attendanceFile}
        accept=".csv,text/csv"
        submit={copy.attendanceImport}
        disabled={disabled}
        onUpload={async (text) => {
          const result = await apiRequest<{ rows: number }>(`/courses/${courseId}/attendance`, { method: 'POST', body: { csv: text } })
          return format(copy.attendanceImported, { rows: result.rows })
        }}
      />
    </div>
  )
}
