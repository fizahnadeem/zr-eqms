'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { moodleError, type MoodleCourse, type MoodlePreview, type SkippedItem, type SyncRun } from '@/features/moodle/types'
import type { CourseOffering } from '@/features/outcomes/types'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { formatDateTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

const MAX_FILE_BYTES = 2 * 1024 * 1024
type Problem = 'columns' | 'student_id' | 'count_invalid' | 'duplicate'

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

  const explain = (failure: unknown) => {
    const code = moodleError(failure instanceof ApiError ? failure.code : null)
    return code ? dict.moodle.errors[code] : dict.moodle.failed
  }

  async function act(action: () => Promise<void>) {
    setBusy(true)
    setMessage(undefined)
    try {
      await action()
    } catch (failure) {
      setMessage(explain(failure))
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
    })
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
                      else setMessage(explain(new ApiError(200, run.errorCode ?? '')))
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

function SkippedList({ skipped }: { skipped: SkippedItem[] }) {
  const { dict } = useI18n()
  const copy = dict.moodle.course
  if (skipped.length === 0) return null
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium">{copy.skippedTitle}</p>
      <ul className="list-disc ps-5 text-muted-foreground">
        {skipped.map((item) => (
          <li key={item.item}>
            <bdi dir="auto">{item.item}</bdi>: {copy.reasons[item.reason]}
          </li>
        ))}
      </ul>
    </div>
  )
}

function PreviewView({ preview }: { preview: MoodlePreview }) {
  const { dict, format } = useI18n()
  const copy = dict.moodle.course
  return (
    <section aria-label={copy.previewTitle} className="space-y-3 rounded-lg border border-border p-4">
      <h3 className="font-medium">{copy.previewTitle}</h3>
      <p className="text-sm tabular-nums">{format(copy.previewSummary, { rows: preview.rows, students: preview.students })}</p>
      {preview.withoutNumber > 0 && <p className="text-sm text-muted-foreground">{format(copy.withoutNumber, { count: preview.withoutNumber })}</p>}
      {preview.assessments.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-start text-muted-foreground">
              <tr>
                <th scope="col" className="p-2 text-start font-medium">{copy.assessment}</th>
                <th scope="col" className="p-2 text-start font-medium">{copy.clo}</th>
                <th scope="col" className="p-2 text-start font-medium">{copy.students}</th>
              </tr>
            </thead>
            <tbody>
              {preview.assessments.map((row) => (
                <tr key={`${row.assessment}-${row.clo}`} className="border-t border-border">
                  <td className="p-2" dir="ltr">{row.assessment}</td>
                  <td className="p-2" dir="ltr">{row.clo}</td>
                  <td className="p-2 tabular-nums">{row.students}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SkippedList skipped={preview.skipped} />
    </section>
  )
}

function Runs({ runs }: { runs: SyncRun[] }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.moodle.course
  return (
    <section aria-label={copy.runsTitle} className="space-y-2">
      <h3 className="font-medium">{copy.runsTitle}</h3>
      {runs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.noRuns}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {runs.map((run) => {
            const code = moodleError(run.errorCode)
            return (
              <li key={run.id} className="space-y-1 px-3 py-2" data-testid="moodle-run">
                <p className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={run.status === 'ok' ? 'success' : 'danger'}>{run.status === 'ok' ? copy.sources[run.source] : copy.runFailed}</StatusBadge>
                  <span className="tabular-nums">{run.status === 'ok' ? format(copy.runOk, { rows: run.rows, students: run.students }) : code ? dict.moodle.errors[code] : run.errorCode}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {copy.sources[run.source]} · {run.requestedBy} · {formatDateTime(run.startedAt, locale)}
                </p>
                {run.withoutNumber > 0 && <p className="text-xs text-muted-foreground">{format(copy.withoutNumber, { count: run.withoutNumber })}</p>}
                <SkippedList skipped={run.skipped} />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function UploadCard({
  id,
  title,
  description,
  label,
  accept,
  submit,
  disabled,
  onUpload,
}: {
  id: string
  title: string
  description: string
  label: string
  accept: string
  submit: string
  disabled: boolean
  onUpload: (text: string) => Promise<string>
}) {
  const { dict, format } = useI18n()
  const copy = dict.moodle.course
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [rows, setRows] = useState<string[]>([])

  async function readFile(file: File | undefined) {
    setMessage(undefined)
    setRows([])
    if (!file) return
    if (file.size > MAX_FILE_BYTES) return setMessage(copy.fileTooLarge)
    setText(await file.text())
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!text) return setMessage(copy.chooseFile)
    setBusy(true)
    setRows([])
    try {
      toast.success(await onUpload(text))
      setText('')
      setMessage(undefined)
      ;(event.target as HTMLFormElement).reset()
    } catch (failure) {
      const code = moodleError(failure instanceof ApiError ? failure.code : null)
      setMessage(code ? dict.moodle.errors[code] : dict.moodle.failed)
      if (failure instanceof ApiError && failure.code === 'invalid_attendance') {
        setRows(
          failure.fields.map((field) => {
            const [, line, problem] = field.split(':')
            return format(copy.rowProblem, { line, problem: copy.problems[problem as Problem] ?? problem })
          }),
        )
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          <FormField id={id} label={label}>
            <Input id={id} type="file" accept={accept} disabled={disabled} onChange={(event) => void readFile(event.target.files?.[0])} />
          </FormField>
          {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
          {rows.length > 0 && (
            <ul className="list-disc ps-5 text-sm text-destructive">
              {rows.map((row) => (
                <li key={row}>{row}</li>
              ))}
            </ul>
          )}
          <Button type="submit" disabled={busy || disabled}>{submit}</Button>
        </form>
      </CardContent>
    </Card>
  )
}
