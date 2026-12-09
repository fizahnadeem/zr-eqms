'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useColleges } from '@/features/admin/use-colleges'
import { ApiError } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Phase 11, role scoping: the university's colleges and which college each programme belongs to. Live only. */
export function CollegesPanel() {
  const { dict, format } = useI18n()
  const copy = dict.admin.colleges
  const data = useColleges()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'loading') return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  const collegeOf = (programId: string) => data.colleges.find((c) => c.programIds.includes(programId))?.id ?? ''

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!code.trim() || !name.trim()) return setError(copy.required)
    setSaving(true)
    try {
      await data.addCollege(code.trim(), name.trim())
      toast.success(format(copy.added, { name: name.trim() }))
      setCode('')
      setName('')
      setError(undefined)
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'college_code_exists' ? copy.exists : copy.failed)
    } finally {
      setSaving(false)
    }
  }

  async function run(action: () => Promise<void>, success: string) {
    try {
      await action()
      toast.success(success)
    } catch {
      toast.error(copy.failed)
    }
  }

  return (
    <div className="max-w-4xl space-y-6" data-testid="colleges-panel">
      <p className="text-sm text-muted-foreground">{copy.description}</p>
      <form onSubmit={handleAdd} noValidate className="flex flex-wrap items-end gap-3">
        <FormField id="college-code" label={copy.code} className="w-32">
          <Input id="college-code" value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} />
        </FormField>
        <FormField id="college-name" label={copy.name} className="min-w-56 flex-1">
          <Input id="college-name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <Button type="submit" disabled={saving}>
          {copy.add}
        </Button>
        {error && (
          <p role="alert" className="w-full text-xs text-destructive">
            {error}
          </p>
        )}
      </form>

      {data.colleges.length === 0 ? (
        <EmptyState title={copy.empty} description={copy.emptyHint} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[520px] text-sm">
            <caption className="sr-only">{dict.admin.tabs.colleges}</caption>
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="p-3 text-start font-medium">{copy.code}</th>
                <th scope="col" className="p-3 text-start font-medium">{copy.name}</th>
                <th scope="col" className="p-3 text-start font-medium">{copy.programs}</th>
                <th scope="col" className="p-3 text-end font-medium"><span className="sr-only">{copy.remove}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.colleges.map((college) => (
                <tr key={college.id}>
                  <td className="p-3 font-mono">{college.code}</td>
                  <th scope="row" className="p-3 text-start font-medium">{college.name}</th>
                  <td className="p-3 tabular-nums">{college.programIds.length}</td>
                  <td className="p-3 text-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={format(copy.removeLabel, { name: college.name })}
                      onClick={() =>
                        void run(() => data.removeCollege(college.id), format(copy.removed, { name: college.name }))
                      }
                    >
                      {copy.remove}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">{copy.programCollege}</h2>
        {data.programs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noPrograms}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {data.programs.map((program) => (
              <li key={program.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <span className="text-sm">
                  <span className="font-mono">{program.code}</span> · {program.name}
                </span>
                <NativeSelect
                  aria-label={format(copy.collegeOf, { name: program.name })}
                  className="h-8 w-56"
                  value={collegeOf(program.id)}
                  disabled={data.colleges.length === 0}
                  onChange={(event) =>
                    void run(
                      () => data.moveProgram(program.id, event.target.value || null),
                      format(copy.moved, { program: program.code }),
                    )
                  }
                >
                  <option value="">{copy.none}</option>
                  {data.colleges.map((college) => (
                    <option key={college.id} value={college.id}>
                      {college.name}
                    </option>
                  ))}
                </NativeSelect>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
