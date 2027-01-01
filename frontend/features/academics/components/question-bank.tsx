'use client'

import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { BankQuestion, BloomLevel, QuestionInput } from '@/features/academics/types'
import { BLOOM_LEVELS, HIGHER_ORDER_TARGET, bloomCounts, higherOrderShare, questionStatusTone } from '@/features/academics/utils'
import { useSession } from '@/features/auth/session-context'
import type { CourseOffering } from '@/features/outcomes/types'
import { questionReviewError } from '@/features/academics/errors'
import { apiRequest } from '@/lib/api/browser-client'
import { formatPercent } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useScope } from '@/lib/hooks/use-scope'
import { useI18n } from '@/lib/i18n/i18n-context'

interface BankProps {
  courses: CourseOffering[]
  questions: BankQuestion[]
  onChanged: () => Promise<void>
}

const courseLabel = (course: CourseOffering) => `${course.code} · ${course.title} (${course.term})`

/** ACD-1: exam questions per CLO, with the Bloom spread of the selection. Draft, reviewed by another person, approved. */
export function QuestionBank({ courses, questions, onChanged }: BankProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.academics.questions
  const session = useSession()
  const { canEdit, canReview, canApprove } = usePermissions()
  // Phase 11: questions follow their course; change buttons only for courses in the caller's scope.
  const { changesCourse } = useScope()
  const editableCourses = courses.filter((course) => changesCourse(course.id))
  const [courseId, setCourseId] = useState('')
  const [editing, setEditing] = useState<BankQuestion | 'new' | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const shown = courseId ? questions.filter((question) => question.courseId === courseId) : questions
  const counts = bloomCounts(shown)
  const share = higherOrderShare(shown)

  async function act(question: BankQuestion, action: 'review' | 'approve') {
    setBusy(question.id)
    try {
      await apiRequest(`/questions/${question.id}/${action}`, { method: 'POST', body: {} })
      toast.success(action === 'review' ? copy.reviewed : copy.approvedToast)
      await onChanged()
    } catch (failure) {
      const problem = questionReviewError(failure)
      if (problem === 'changed') {
        toast.error(copy.changedElsewhere)
        await onChanged()
      } else toast.error(problem === 'own' ? copy.ownQuestion : dict.academics.failed)
    } finally {
      setBusy(null)
    }
  }

  if (courses.length === 0) return <p className="text-sm text-muted-foreground">{copy.noCourses}</p>

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{copy.description}</p>
        {canEdit && editableCourses.length > 0 && (
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" className="size-4" />
            {copy.add}
          </Button>
        )}
      </div>
      <div className="w-full max-w-sm space-y-2">
        <Label htmlFor="questions-course">{dict.academics.course}</Label>
        <NativeSelect id="questions-course" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
          <option value="">{dict.academics.allCourses}</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {courseLabel(course)}
            </option>
          ))}
        </NativeSelect>
      </div>

      {shown.length > 0 && (
        <section aria-labelledby="bloom-levels" className="space-y-4 rounded-lg border border-border bg-card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="bloom-levels" className="font-semibold">
              {copy.bloomTitle}
            </h2>
            <p className="text-sm text-muted-foreground tabular-nums">
              {format(copy.higherOrderShare, { share: formatPercent(share * 100, locale) })}
            </p>
          </div>
          <ul className="space-y-2">
            {BLOOM_LEVELS.map((level) => {
              const percent = Math.round((counts[level] / shown.length) * 100)
              return (
                <li key={level} className="grid grid-cols-[7rem_minmax(0,1fr)_2rem] items-center gap-3 text-sm">
                  <span>{copy.bloom[level]}</span>
                  <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${percent}%` }} />
                  </span>
                  <span className="text-end tabular-nums">{counts[level]}</span>
                </li>
              )
            })}
          </ul>
          <p
            role="status"
            className={`rounded-md border px-3 py-2 text-sm ${share >= HIGHER_ORDER_TARGET ? 'border-border bg-muted/50' : 'border-warning bg-warning-subtle'}`}
          >
            {share >= HIGHER_ORDER_TARGET ? copy.healthy : copy.lowShare}
          </p>
        </section>
      )}

      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[52rem] text-sm">
            <caption className="sr-only">{dict.academics.tabs.questionBank}</caption>
            <thead className="bg-muted/50">
              <tr>
                <th scope="col" className="p-3 text-start font-medium">{dict.academics.course}</th>
                <th scope="col" className="p-3 text-start font-medium">{copy.question}</th>
                <th scope="col" className="p-3 text-start font-medium">{copy.level}</th>
                <th scope="col" className="p-3 text-end font-medium">{copy.marks}</th>
                <th scope="col" className="p-3 text-start font-medium">{copy.status}</th>
                <th scope="col" className="p-3 text-start font-medium">{copy.author}</th>
                <th scope="col" className="p-3 text-start font-medium">{copy.actions}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((question) => {
                const mine = question.authorId === session?.userId
                return (
                  <tr key={question.id} className="border-t border-border align-top">
                    <td className="p-3 whitespace-nowrap tabular-nums">
                      {question.courseCode} · {question.cloCode}
                    </td>
                    <td className="p-3 whitespace-pre-line">{question.text}</td>
                    <td className="p-3">{copy.bloom[question.bloom]}</td>
                    <td className="p-3 text-end tabular-nums">{question.marks}</td>
                    <td className="p-3">
                      <StatusBadge tone={questionStatusTone(question.status)}>{copy.questionStatus[question.status]}</StatusBadge>
                    </td>
                    <td className="p-3 text-muted-foreground">{question.author}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        {canEdit && changesCourse(question.courseId) && (mine || canReview) && (
                          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setEditing(question)}>
                            {dict.academics.edit}
                          </Button>
                        )}
                        {canReview && changesCourse(question.courseId) && !mine && question.status === 'draft' && (
                          <Button size="sm" disabled={busy !== null} onClick={() => void act(question, 'review')}>
                            {copy.review}
                          </Button>
                        )}
                        {canApprove && changesCourse(question.courseId) && question.status === 'reviewed' && (
                          <Button size="sm" disabled={busy !== null} onClick={() => void act(question, 'approve')}>
                            {copy.approve}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <QuestionDialog
          courses={editing === 'new' ? editableCourses : courses}
          question={editing === 'new' ? null : editing}
          initialCourse={editableCourses.find((c) => c.id === courseId)?.id ?? editableCourses[0]?.id ?? courses[0].id}
          canDelete={editing !== 'new' && (canApprove || (editing.authorId === session?.userId && editing.status === 'draft'))}
          onClose={() => setEditing(null)}
          onChanged={onChanged}
        />
      )}
    </div>
  )
}

function QuestionDialog({
  courses,
  question,
  initialCourse,
  canDelete,
  onClose,
  onChanged,
}: {
  courses: CourseOffering[]
  question: BankQuestion | null
  initialCourse: string
  canDelete: boolean
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict } = useI18n()
  const copy = dict.academics.questions
  const form = copy.form
  const [courseId, setCourseId] = useState(question?.courseId ?? initialCourse)
  const course = courses.find((c) => c.id === courseId)
  const [cloId, setCloId] = useState(question?.cloId ?? course?.clos[0]?.id ?? '')
  const [text, setText] = useState(question?.text ?? '')
  const [bloom, setBloom] = useState<BloomLevel>(question?.bloom ?? 'apply')
  const [marks, setMarks] = useState(String(question?.marks ?? 5))
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  function changeCourse(id: string) {
    setCourseId(id)
    setCloId(courses.find((c) => c.id === id)?.clos[0]?.id ?? '')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!courseId || !cloId || !text.trim()) return setError(form.required)
    if (!/^\d{1,3}$/.test(marks) || Number(marks) < 1 || Number(marks) > 100) return setError(form.marksInvalid)
    const body: QuestionInput = { cloId, text: text.trim(), bloom, marks: Number(marks) }
    setError('')
    setSubmitting(true)
    try {
      if (question) await apiRequest(`/questions/${question.id}`, { method: 'PUT', body })
      else await apiRequest(`/courses/${courseId}/questions`, { method: 'POST', body })
      toast.success(form.saved)
      await onChanged()
      onClose()
    } catch {
      setError(dict.academics.failed)
      setSubmitting(false)
    }
  }

  async function remove() {
    if (!question) return
    setSubmitting(true)
    try {
      await apiRequest(`/questions/${question.id}`, { method: 'DELETE' })
      toast.success(copy.deleted)
      await onChanged()
      onClose()
    } catch {
      setError(dict.academics.failed)
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{question ? form.titleEdit : form.titleNew}</DialogTitle>
            {question && <DialogDescription>{form.description}</DialogDescription>}
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="question-course" label={form.course}>
              <NativeSelect id="question-course" value={courseId} disabled={question !== null} onChange={(event) => changeCourse(event.target.value)}>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {courseLabel(c)}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="question-clo" label={form.clo}>
              <NativeSelect id="question-clo" value={cloId} onChange={(event) => setCloId(event.target.value)}>
                {(course?.clos ?? []).map((clo) => (
                  <option key={clo.id} value={clo.id}>
                    {clo.code}: {clo.statement.length > 60 ? `${clo.statement.slice(0, 60)}…` : clo.statement}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <FormField id="question-text" label={form.text}>
            <Textarea id="question-text" rows={4} maxLength={4000} value={text} onChange={(event) => setText(event.target.value)} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="question-bloom" label={form.bloom}>
              <NativeSelect id="question-bloom" value={bloom} onChange={(event) => setBloom(event.target.value as BloomLevel)}>
                {BLOOM_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {copy.bloom[level]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="question-marks" label={form.marks}>
              <Input id="question-marks" inputMode="numeric" dir="ltr" value={marks} onChange={(event) => setMarks(event.target.value)} />
            </FormField>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            {canDelete ? (
              <Button type="button" variant="ghost" className="text-destructive" disabled={submitting} onClick={() => void remove()}>
                {dict.academics.delete}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                {dict.academics.cancel}
              </Button>
              <Button type="submit" disabled={submitting}>
                {dict.academics.save}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
