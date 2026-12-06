'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { CourseOffering, MarksImportResult } from '@/features/outcomes/types'
import { computeCloAttainment, parseMarksCsv, parseRowErrors } from '@/features/outcomes/utils'
import { ApiError } from '@/lib/api/browser-client'
import { formatDateTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { SyntheticDataNotice } from '@/features/pilot/synthetic-data-notice'

const MAX_FILE_BYTES = 2 * 1024 * 1024

interface MarksImportProps {
  courses: CourseOffering[]
  passThreshold: number
  disabled: boolean
  onImport: (courseId: string, csv: string) => Promise<MarksImportResult>
}

/** OBE-2: one course at a time, all or nothing. The preview is local; the server validates and calculates. */
export function MarksImport({ courses, passThreshold, disabled, onImport }: MarksImportProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.outcomes.marks
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '')
  const [csv, setCsv] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<{ line: number; problem: keyof typeof copy.problems }[]>([])
  const course = courses.find((item) => item.id === courseId) ?? null
  const parsed = parseMarksCsv(csv)
  const preview = computeCloAttainment(parsed.rows, passThreshold)

  function edit(next: string) {
    setCsv(next)
    setMessage(null)
    setRowErrors([])
  }

  async function readFile(file: File | undefined) {
    if (!file) return
    if (file.size > MAX_FILE_BYTES) return setMessage(copy.fileTooLarge)
    edit(await file.text())
  }

  async function handleImport() {
    if (!course || parsed.rows.length === 0) return setMessage(copy.csvRequired)
    setBusy(true)
    try {
      const result = await onImport(course.id, csv)
      toast.success(format(copy.imported, { rows: result.rows, students: result.students }))
      edit('')
    } catch (error) {
      const code = error instanceof ApiError ? error.code : ''
      if (code === 'invalid_marks' && error instanceof ApiError) setRowErrors(parseRowErrors(error.fields))
      const messages: Record<string, string> = {
        invalid_marks: copy.rowErrors,
        course_file_locked: copy.locked,
        no_rows: copy.noRows,
        too_many_rows: copy.tooMany,
      }
      setMessage(messages[code] ?? copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>{copy.title}</CardTitle>
          <CardDescription className="leading-relaxed">{copy.description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <SyntheticDataNotice />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="marks-course">{copy.course}</Label>
              <NativeSelect id="marks-course" value={courseId} disabled={disabled || busy} onChange={(event) => setCourseId(event.target.value)}>
                {courses.map((item) => (
                  <option key={item.id} value={item.id}>{`${item.code} · ${item.term}`}</option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-2">
              <Label htmlFor="marks-file">{copy.file}</Label>
              <input
                id="marks-file"
                type="file"
                accept=".csv,text/csv"
                disabled={disabled || busy}
                onChange={(event) => void readFile(event.target.files?.[0])}
                className="block w-full text-sm file:me-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-1.5 file:text-sm"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="marks-csv">{copy.paste}</Label>
            <Textarea
              id="marks-csv"
              value={csv}
              rows={8}
              dir="ltr"
              readOnly={disabled || busy}
              placeholder={copy.placeholder}
              onChange={(event) => edit(event.target.value)}
              className="font-mono text-xs"
            />
          </div>
          <div aria-live="polite" className="space-y-2 text-sm">
            {parsed.rows.length > 0 && <p>{format(copy.preview, { rows: parsed.rows.length })}</p>}
            {parsed.invalidCount > 0 && <StatusBadge tone="danger">{format(copy.invalidRows, { count: parsed.invalidCount })}</StatusBadge>}
            {preview.length > 0 && (
              <div className="space-y-1">
                <p className="font-medium">{copy.attainmentTitle}</p>
                <ul className="space-y-0.5 text-muted-foreground" data-testid="attainment-preview">
                  {preview.map((result) => (
                    <li key={`${result.courseCode}-${result.cloCode}`} className="tabular-nums">
                      {format(copy.attainmentRow, {
                        course: result.courseCode,
                        clo: result.cloCode,
                        percent: result.percent,
                        attained: result.attained,
                        students: result.students,
                        threshold: passThreshold,
                      })}
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">{copy.previewNote}</p>
              </div>
            )}
            {message && (
              <div role="alert" className="space-y-1 rounded-md border border-destructive/30 p-3">
                <p>{message}</p>
                {rowErrors.length > 0 && (
                  <ul className="list-inside list-disc text-muted-foreground">
                    {rowErrors.map((row) => (
                      <li key={`${row.line}-${row.problem}`}>
                        {format(copy.rowError, { line: row.line, problem: copy.problems[row.problem] ?? row.problem })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          <Button onClick={() => void handleImport()} disabled={disabled || busy || !course}>
            {busy ? copy.importing : copy.importButton}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{copy.course}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-3">
            {courses.map((item) => (
              <li key={item.id} className="space-y-1 rounded-md border border-border p-3 text-sm">
                <p className="font-medium">{`${item.code} · ${item.term}`}</p>
                <p className="text-muted-foreground">
                  {item.lastImport
                    ? format(copy.lastImport, { date: formatDateTime(item.lastImport, locale), rows: item.marksRows, students: item.students })
                    : copy.noImport}
                </p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
