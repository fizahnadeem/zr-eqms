'use client'

import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SectionIntro } from '@/features/outcomes/components/outcome-tables'
import type { AcademicTerm } from '@/features/outcomes/types'
import { useTerms } from '@/features/outcomes/use-outcomes'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Phase 11: term dates, so trends and reports order terms by date rather than by name. */
export function TermsPanel({ canAdminister }: { canAdminister: boolean }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.outcomes.terms
  const data = useTerms()
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'loading') return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  async function remove(term: AcademicTerm) {
    try {
      await data.remove(term.name)
      toast.success(format(copy.removed, { name: term.name }))
    } catch {
      toast.error(copy.failed)
    }
  }

  return (
    <div className="space-y-4">
      <SectionIntro title={copy.title} description={copy.description} />
      {!canAdminister && <p className="text-sm text-muted-foreground">{copy.adminOnly}</p>}
      {data.terms.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.name}</TableHead>
                <TableHead>{copy.startsOn}</TableHead>
                <TableHead>{copy.endsOn}</TableHead>
                <TableHead className="text-end">{copy.courses}</TableHead>
                {canAdminister && <TableHead><span className="sr-only">{copy.edit}</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.terms.map((term) =>
                editing === term.name ? (
                  <TableRow key={term.name}>
                    <TableCell colSpan={canAdminister ? 5 : 4}>
                      <TermForm term={term} onSave={data.save} onDone={() => setEditing(null)} />
                    </TableCell>
                  </TableRow>
                ) : (
                  <TableRow key={term.name}>
                    <TableCell className="whitespace-nowrap font-medium">{term.name}</TableCell>
                    <TableCell className="whitespace-nowrap">{term.startsOn ? formatDate(term.startsOn, locale) : <span className="text-muted-foreground">{copy.noDates}</span>}</TableCell>
                    <TableCell className="whitespace-nowrap">{term.endsOn ? formatDate(term.endsOn, locale) : '—'}</TableCell>
                    <TableCell className="text-end tabular-nums">{term.courses}</TableCell>
                    {canAdminister && (
                      <TableCell className="whitespace-nowrap text-end">
                        <Button type="button" variant="ghost" size="sm" aria-label={format(copy.editFor, { name: term.name })} onClick={() => setEditing(term.name)}>
                          {copy.edit}
                        </Button>
                        {term.startsOn && (
                          <Button type="button" variant="ghost" size="sm" aria-label={format(copy.removeFor, { name: term.name })} onClick={() => void remove(term)}>
                            {copy.remove}
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        </div>
      )}
      {canAdminister &&
        (adding ? (
          <div className="rounded-lg border border-dashed border-border p-4">
            <TermForm onSave={data.save} onDone={() => setAdding(false)} />
          </div>
        ) : (
          <Button type="button" variant="outline" onClick={() => setAdding(true)}>
            {copy.newTerm}
          </Button>
        ))}
    </div>
  )
}

function TermForm({ term, onSave, onDone }: { term?: AcademicTerm; onSave: (name: string, startsOn: string, endsOn: string | null) => Promise<void>; onDone: () => void }) {
  const { dict, format } = useI18n()
  const copy = dict.outcomes.terms
  const [name, setName] = useState(term?.name ?? '')
  const [startsOn, setStartsOn] = useState(term?.startsOn ?? '')
  const [endsOn, setEndsOn] = useState(term?.endsOn ?? '')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const id = term ? `term-${term.name.replace(/\W+/g, '-')}` : 'term-new'

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || trimmed.length > 40 || !startsOn || (endsOn && endsOn <= startsOn)) return setError(copy.invalid)
    setBusy(true)
    try {
      await onSave(trimmed, startsOn, endsOn || null)
      toast.success(format(copy.saved, { name: trimmed }))
      onDone()
    } catch {
      setError(copy.failed)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-wrap items-end gap-3">
      {!term && (
        <div className="space-y-1">
          <Label htmlFor={`${id}-name`}>{copy.newName}</Label>
          <Input id={`${id}-name`} value={name} maxLength={40} className="w-48" onChange={(event) => setName(event.target.value)} />
        </div>
      )}
      {term && <p className="w-full text-sm font-medium sm:w-auto sm:self-center">{term.name}</p>}
      <div className="space-y-1">
        <Label htmlFor={`${id}-starts`}>{copy.startsOn}</Label>
        <Input id={`${id}-starts`} type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-ends`}>{copy.endsOn}</Label>
        <Input id={`${id}-ends`} type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
      </div>
      <Button type="submit" disabled={busy}>{copy.save}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={onDone}>{copy.cancel}</Button>
      {error && <p role="alert" className="basis-full text-sm text-destructive">{error}</p>}
    </form>
  )
}
