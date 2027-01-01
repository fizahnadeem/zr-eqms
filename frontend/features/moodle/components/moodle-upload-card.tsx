'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { moodleError } from '@/features/moodle/types'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

const MAX_FILE_BYTES = 2 * 1024 * 1024
type Problem = 'columns' | 'student_id' | 'count_invalid' | 'duplicate'

/** Upload one Moodle file (XML grade export or attendance CSV); row problems are listed under the form. */
export function UploadCard({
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
