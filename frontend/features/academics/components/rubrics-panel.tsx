'use client'

import { Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Rubric, RubricInput } from '@/features/academics/types'
import { weightTotal } from '@/features/academics/utils'
import type { CourseOffering } from '@/features/outcomes/types'
import { apiRequest } from '@/lib/api/browser-client'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useScope } from '@/lib/hooks/use-scope'
import { useI18n } from '@/lib/i18n/i18n-context'

interface PanelProps {
  courses: CourseOffering[]
  rubrics: Rubric[]
  onChanged: () => Promise<void>
}

/** ACD-1: marking rubrics per course; criteria add up to 100 and may point at a CLO. */
export function RubricsPanel({ courses, rubrics, onChanged }: PanelProps) {
  const { dict, format } = useI18n()
  const copy = dict.academics.rubrics
  const { canEdit } = usePermissions()
  // Phase 11: rubrics follow their course; change buttons only for courses in the caller's scope.
  const { changesCourse } = useScope()
  const editableCourses = courses.filter((course) => changesCourse(course.id))
  const [courseId, setCourseId] = useState('')
  const [editing, setEditing] = useState<Rubric | 'new' | null>(null)
  const shown = courseId ? rubrics.filter((rubric) => rubric.courseId === courseId) : rubrics

  if (courses.length === 0) return <p className="text-sm text-muted-foreground">{dict.academics.questions.noCourses}</p>

  return (
    <div className="space-y-4">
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
        <Label htmlFor="rubrics-course">{dict.academics.course}</Label>
        <NativeSelect id="rubrics-course" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
          <option value="">{dict.academics.allCourses}</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.code} · {course.title} ({course.term})
            </option>
          ))}
        </NativeSelect>
      </div>
      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {shown.map((rubric) => (
            <li key={rubric.id}>
              <article aria-labelledby={`rubric-${rubric.id}`} className="h-full space-y-3 rounded-lg border border-border bg-card p-5">
                <header className="flex items-start justify-between gap-3">
                  <div>
                    <h2 id={`rubric-${rubric.id}`} className="font-semibold">
                      {rubric.title}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {rubric.courseCode} · {format(copy.updatedBy, { name: rubric.updatedBy })}
                    </p>
                  </div>
                  {canEdit && changesCourse(rubric.courseId) && (
                    <Button size="sm" variant="outline" onClick={() => setEditing(rubric)}>
                      {dict.academics.edit}
                      <span className="sr-only">: {rubric.title}</span>
                    </Button>
                  )}
                </header>
                <table className="w-full text-sm">
                  <caption className="sr-only">{rubric.title}</caption>
                  <thead>
                    <tr className="text-muted-foreground">
                      <th scope="col" className="py-1 text-start font-medium">
                        {copy.criterion}
                      </th>
                      <th scope="col" className="py-1 text-start font-medium">
                        {copy.clo}
                      </th>
                      <th scope="col" className="py-1 text-end font-medium">
                        {copy.weight}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rubric.criteria.map((criterion, index) => (
                      <tr key={index} className="border-t border-border align-top">
                        <td className="py-2">
                          <p>{criterion.name}</p>
                          {criterion.description && <p className="text-muted-foreground">{criterion.description}</p>}
                        </td>
                        <td className="py-2">{criterion.cloCode ?? '—'}</td>
                        <td className="py-2 text-end tabular-nums">{criterion.weight}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </article>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <RubricDialog
          courses={editing === 'new' ? editableCourses : courses}
          rubric={editing === 'new' ? null : editing}
          initialCourse={editableCourses.find((c) => c.id === courseId)?.id ?? editableCourses[0]?.id ?? courses[0].id}
          onClose={() => setEditing(null)}
          onChanged={onChanged}
        />
      )}
    </div>
  )
}

interface Row {
  name: string
  weight: string
  cloId: string
  description: string
}

const EMPTY_ROW: Row = { name: '', weight: '', cloId: '', description: '' }

function RubricDialog({
  courses,
  rubric,
  initialCourse,
  onClose,
  onChanged,
}: {
  courses: CourseOffering[]
  rubric: Rubric | null
  initialCourse: string
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const { dict, format } = useI18n()
  const copy = dict.academics.rubrics
  const form = copy.form
  const [courseId, setCourseId] = useState(rubric?.courseId ?? initialCourse)
  const [title, setTitle] = useState(rubric?.title ?? '')
  const [rows, setRows] = useState<Row[]>(
    rubric
      ? rubric.criteria.map((c) => ({ name: c.name, weight: String(c.weight), cloId: c.cloId ?? '', description: c.description }))
      : [{ ...EMPTY_ROW, weight: '100' }],
  )
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const clos = courses.find((c) => c.id === courseId)?.clos ?? []
  const total = weightTotal(rows.map((row) => ({ weight: Number(row.weight) })))

  const update = (index: number, key: keyof Row, value: string) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, [key]: value } : row)))

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!courseId || !title.trim() || rows.some((row) => !row.name.trim())) return setError(form.required)
    if (rows.some((row) => !/^\d{1,3}$/.test(row.weight) || Number(row.weight) < 1) || total !== 100) {
      return setError(form.totalInvalid)
    }
    const body: RubricInput = {
      title: title.trim(),
      criteria: rows.map((row) => ({
        name: row.name.trim(),
        weight: Number(row.weight),
        cloId: row.cloId || null,
        description: row.description.trim(),
      })),
    }
    setError('')
    setSubmitting(true)
    try {
      if (rubric) await apiRequest(`/rubrics/${rubric.id}`, { method: 'PUT', body })
      else await apiRequest(`/courses/${courseId}/rubrics`, { method: 'POST', body })
      toast.success(form.saved)
      await onChanged()
      onClose()
    } catch {
      setError(dict.academics.failed)
      setSubmitting(false)
    }
  }

  async function remove() {
    if (!rubric) return
    setSubmitting(true)
    try {
      await apiRequest(`/rubrics/${rubric.id}`, { method: 'DELETE' })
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{rubric ? form.titleEdit : form.titleNew}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="rubric-course" label={form.course}>
              <NativeSelect
                id="rubric-course"
                value={courseId}
                disabled={rubric !== null}
                onChange={(event) => {
                  setCourseId(event.target.value)
                  setRows((current) => current.map((row) => ({ ...row, cloId: '' })))
                }}
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.title} ({c.term})
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="rubric-title" label={form.title}>
              <Input id="rubric-title" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
            </FormField>
          </div>
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">{form.criteria}</legend>
            {rows.map((row, index) => {
              const number = index + 1
              return (
                <div key={index} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_auto]">
                  <Input
                    aria-label={format(form.name, { number })}
                    maxLength={200}
                    value={row.name}
                    onChange={(event) => update(index, 'name', event.target.value)}
                  />
                  <Input
                    aria-label={format(form.weight, { number })}
                    inputMode="numeric"
                    dir="ltr"
                    value={row.weight}
                    onChange={(event) => update(index, 'weight', event.target.value)}
                  />
                  <NativeSelect
                    aria-label={format(form.clo, { number })}
                    value={row.cloId}
                    onChange={(event) => update(index, 'cloId', event.target.value)}
                  >
                    <option value="">{form.noClo}</option>
                    {clos.map((clo) => (
                      <option key={clo.id} value={clo.id}>
                        {clo.code}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={format(form.removeCriterion, { number })}
                    disabled={rows.length === 1}
                    onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </Button>
                  <Input
                    aria-label={format(form.description, { number })}
                    className="sm:col-span-4"
                    maxLength={500}
                    value={row.description}
                    onChange={(event) => update(index, 'description', event.target.value)}
                  />
                </div>
              )
            })}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {rows.length < 12 ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setRows((current) => [...current, { ...EMPTY_ROW }])}>
                  <Plus aria-hidden="true" className="size-4" />
                  {form.addCriterion}
                </Button>
              ) : (
                <span />
              )}
              <p aria-live="polite" className={`text-sm tabular-nums ${total === 100 ? 'text-muted-foreground' : 'text-destructive'}`}>
                {format(form.total, { total })}
              </p>
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            {rubric ? (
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
