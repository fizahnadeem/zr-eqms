'use client'

import { useState, type FormEvent } from 'react'
import { FormField } from '@/components/shared/form-field'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { EarlyWarning, EarlyWarnings } from '@/features/academics/types'
import { warningLevelTone } from '@/features/academics/utils'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { formatDate, formatNumber } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/** ACD-1: students flagged from imported marks, by pseudonymous code only. Null: the role may not see them. */
export function EarlyWarningsPanel({ programId, warnings }: { programId: string; warnings: EarlyWarnings | null }) {
  const { dict, format } = useI18n()
  const copy = dict.academics.warnings

  if (!warnings) return <p className="text-sm text-muted-foreground">{copy.noAccess}</p>

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="max-w-3xl text-sm text-muted-foreground">{copy.description}</p>
        <p className="text-sm text-muted-foreground">{copy.lmsNote}</p>
      </div>
      <Lookup programId={programId} />
      <p className="text-sm font-medium tabular-nums">
        {format(copy.summary, { flagged: warnings.warnings.length, students: warnings.students, threshold: warnings.passThreshold })}
      </p>
      {warnings.warnings.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[48rem] text-sm">
            <caption className="sr-only">{dict.academics.tabs.warnings}</caption>
            <WarningHead />
            <tbody>
              {warnings.warnings.map((warning) => (
                <WarningRow key={warning.code} warning={warning} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function WarningHead() {
  const { dict } = useI18n()
  const copy = dict.academics.warnings
  return (
    <thead className="bg-muted/50">
      <tr>
        <th scope="col" className="p-3 text-start font-medium">
          {copy.student}
        </th>
        <th scope="col" className="p-3 text-start font-medium">
          {copy.level}
        </th>
        <th scope="col" className="p-3 text-start font-medium">
          {copy.flags}
        </th>
        <th scope="col" className="p-3 text-start font-medium">
          {copy.courses}
        </th>
        <th scope="col" className="p-3 text-start font-medium">
          {copy.termTrend}
        </th>
      </tr>
    </thead>
  )
}

function WarningRow({ warning }: { warning: EarlyWarning }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.academics.warnings
  const number = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 1 })
  return (
    <tr className="border-t border-border align-top">
      <th scope="row" className="p-3 text-start font-mono text-xs font-normal" dir="ltr">
        {warning.code}
      </th>
      <td className="p-3">
        {warning.level && <StatusBadge tone={warningLevelTone(warning.level)}>{copy.levels[warning.level]}</StatusBadge>}
      </td>
      <td className="p-3">
        <ul className="space-y-1">
          {warning.flags.map((flag) => (
            <li key={flag}>{copy.flag[flag]}</li>
          ))}
        </ul>
      </td>
      <td className="p-3">
        <ul className="space-y-1 tabular-nums">
          {warning.courses.map((course) => (
            <li key={`${course.code}-${course.term}`} className={course.failed ? 'text-destructive' : undefined}>
              {course.average === null
                ? `${course.code} (${course.term}): ${copy.noMarks}`
                : format(copy.courseLine, { code: course.code, term: course.term, average: number(course.average) })}
              {course.missing > 0 && ` · ${format(copy.missing, { count: course.missing })}`}
              {course.attendance !== null && ` · ${format(copy.attendance, { percent: number(course.attendance) })}`}
              {course.lastActive && ` · ${format(copy.lastActive, { date: formatDate(course.lastActive, locale) })}`}
              {course.inactive && !course.lastActive && ` · ${copy.neverActive}`}
            </li>
          ))}
        </ul>
      </td>
      <td className="p-3 tabular-nums">{warning.terms.map((term) => `${term.term}: ${number(term.average)}%`).join(' → ')}</td>
    </tr>
  )
}

function Lookup({ programId }: { programId: string }) {
  const { dict, format } = useI18n()
  const copy = dict.academics.warnings.lookup
  const [studentId, setStudentId] = useState('')
  const [result, setResult] = useState<EarlyWarning | 'notFound' | 'failed' | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!studentId.trim()) return
    setSubmitting(true)
    try {
      setResult(
        await apiRequest<EarlyWarning>(`/programs/${programId}/early-warnings/lookup`, {
          method: 'POST',
          body: { studentId: studentId.trim() },
        }),
      )
    } catch (failure) {
      setResult(failure instanceof ApiError && failure.code === 'student_not_found' ? 'notFound' : 'failed')
    } finally {
      setSubmitting(false)
      // The ID is not kept on screen after the check.
      setStudentId('')
    }
  }

  return (
    <section aria-labelledby="student-lookup" className="space-y-3 rounded-lg border border-border bg-card p-5">
      <h2 id="student-lookup" className="font-semibold">
        {copy.title}
      </h2>
      <p className="text-sm text-muted-foreground">{copy.description}</p>
      <form onSubmit={handleSubmit} noValidate className="flex flex-wrap items-end gap-3">
        <FormField id="lookup-student" label={copy.studentId} className="w-full max-w-xs">
          <Input
            id="lookup-student"
            autoComplete="off"
            dir="ltr"
            maxLength={40}
            value={studentId}
            onChange={(event) => setStudentId(event.target.value)}
          />
        </FormField>
        <Button type="submit" disabled={submitting || !studentId.trim()}>
          {copy.submit}
        </Button>
      </form>
      <div role="status" className="text-sm">
        {result === 'notFound' && <p>{copy.notFound}</p>}
        {result === 'failed' && <p>{dict.academics.failed}</p>}
        {result && typeof result === 'object' && result.level === null && <p>{format(copy.notFlagged, { code: result.code })}</p>}
        {result && typeof result === 'object' && result.level !== null && (
          <div className="overflow-x-auto">
            <p className="mb-2">{format(copy.result, { code: result.code })}</p>
            <table className="w-full min-w-[40rem] text-sm">
              <caption className="sr-only">{copy.title}</caption>
              <WarningHead />
              <tbody>
                <WarningRow warning={result} />
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
