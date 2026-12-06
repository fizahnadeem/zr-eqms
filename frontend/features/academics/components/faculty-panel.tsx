'use client'

import { Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { RESEARCH_KINDS, type FacultyProfile, type FacultyProfileInput, type ResearchKind } from '@/features/academics/types'
import { validHours, workloadRatio, workloadState, workloadTone } from '@/features/academics/utils'
import { apiRequest } from '@/lib/api/browser-client'
import { formatNumber } from '@/lib/format'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

interface PanelProps {
  profiles: FacultyProfile[]
  me: FacultyProfile | null
  onChanged: () => Promise<void>
}

/** ACD-1: faculty profiles, one per user account, each written by its owner. */
export function FacultyPanel({ profiles, me, onChanged }: PanelProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.academics.faculty
  const { role, canAdminister } = usePermissions()
  const [editingMine, setEditingMine] = useState(false)
  const [limitFor, setLimitFor] = useState<FacultyProfile | null>(null)
  const hours = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 1 })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{copy.description}</p>
        {me && role !== 'externalReviewer' && (
          <Button size="sm" variant={me.exists ? 'outline' : 'default'} onClick={() => setEditingMine(true)}>
            {me.exists ? copy.editProfile : copy.fillProfile}
          </Button>
        )}
      </div>
      {profiles.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{copy.none}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[56rem] text-sm">
            <caption className="sr-only">{dict.academics.tabs.faculty}</caption>
            <thead className="bg-muted/50">
              <tr>
                <th scope="col" className="p-3 text-start font-medium">
                  {copy.name}
                </th>
                <th scope="col" className="p-3 text-start font-medium">
                  {copy.qualification}
                </th>
                <th scope="col" className="p-3 text-start font-medium">
                  {copy.courses}
                </th>
                <th scope="col" className="p-3 text-end font-medium">
                  {copy.research}
                </th>
                <th scope="col" className="p-3 text-start font-medium">
                  {copy.workload}
                </th>
                <th scope="col" className="p-3 text-end font-medium">
                  {copy.advisees}
                </th>
              </tr>
            </thead>
            <tbody>
              {profiles.map((profile) => {
                const state = workloadState(workloadRatio(profile.teachingHours, profile.workloadLimit))
                return (
                  <tr key={profile.userId} className="border-t border-border align-top">
                    <th scope="row" className="p-3 text-start font-normal">
                      <p className="font-medium">{profile.name}</p>
                      <p className="text-muted-foreground">{profile.rank}</p>
                    </th>
                    <td className="p-3">
                      <p>{profile.qualification}</p>
                      <p className="text-muted-foreground">{profile.specialisation}</p>
                    </td>
                    <td className="p-3">
                      {profile.courses.length === 0
                        ? copy.noCourses
                        : profile.courses.map((course) => `${course.code} (${course.term})`).join(', ')}
                    </td>
                    <td className="p-3 text-end tabular-nums">{profile.research.length}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular-nums">
                          {format(copy.workloadOf, { hours: hours(profile.teachingHours), limit: hours(profile.workloadLimit) })}
                        </span>
                        <StatusBadge tone={workloadTone(state)}>{copy.workloadState[state]}</StatusBadge>
                        {canAdminister && (
                          <Button size="sm" variant="ghost" onClick={() => setLimitFor(profile)}>
                            {copy.setLimit}
                            <span className="sr-only">: {profile.name}</span>
                          </Button>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-end tabular-nums">{profile.advisees}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {editingMine && me && <ProfileDialog me={me} onClose={() => setEditingMine(false)} onChanged={onChanged} />}
      {limitFor && <LimitDialog profile={limitFor} onClose={() => setLimitFor(null)} onChanged={onChanged} />}
    </div>
  )
}

interface ResearchRow {
  title: string
  year: string
  kind: ResearchKind
}

function ProfileDialog({ me, onClose, onChanged }: { me: FacultyProfile; onClose: () => void; onChanged: () => Promise<void> }) {
  const { dict, format } = useI18n()
  const copy = dict.academics.faculty
  const form = copy.form
  const [values, setValues] = useState({
    rank: me.rank,
    qualification: me.qualification,
    specialisation: me.specialisation,
    teachingHours: String(me.teachingHours),
    advisees: String(me.advisees),
  })
  const [research, setResearch] = useState<ResearchRow[]>(
    me.research.map((item) => ({ title: item.title, year: String(item.year), kind: item.kind })),
  )
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const set = (key: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }))
  const updateResearch = (index: number, key: keyof ResearchRow, value: string) =>
    setResearch((current) => current.map((row, i) => (i === index ? { ...row, [key]: value } : row)))

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!validHours(values.teachingHours)) return setError(form.hoursInvalid)
    const advisees = /^\d{1,4}$/.test(values.advisees.trim()) ? Math.min(Number(values.advisees), 1000) : 0
    const badResearch = research.some(
      (row) => !row.title.trim() || !/^\d{4}$/.test(row.year) || Number(row.year) < 1950 || Number(row.year) > 2100,
    )
    if (badResearch) return setError(form.researchInvalid)
    const body: FacultyProfileInput = {
      rank: values.rank.trim(),
      qualification: values.qualification.trim(),
      specialisation: values.specialisation.trim(),
      teachingHours: values.teachingHours.trim(),
      advisees,
      research: research.map((row) => ({ title: row.title.trim(), year: Number(row.year), kind: row.kind })),
    }
    setError('')
    setSubmitting(true)
    try {
      await apiRequest('/faculty/me', { method: 'PUT', body })
      toast.success(form.saved)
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
            <DialogTitle>{form.title}</DialogTitle>
            <DialogDescription>{form.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="profile-rank" label={form.rank} hint={form.rankHint}>
              <Input id="profile-rank" maxLength={100} value={values.rank} onChange={set('rank')} />
            </FormField>
            <FormField id="profile-qualification" label={form.qualification}>
              <Input id="profile-qualification" maxLength={200} value={values.qualification} onChange={set('qualification')} />
            </FormField>
            <FormField id="profile-specialisation" label={form.specialisation}>
              <Input id="profile-specialisation" maxLength={200} value={values.specialisation} onChange={set('specialisation')} />
            </FormField>
            <FormField id="profile-hours" label={form.teachingHours}>
              <Input id="profile-hours" inputMode="decimal" dir="ltr" value={values.teachingHours} onChange={set('teachingHours')} />
            </FormField>
            <FormField id="profile-advisees" label={form.advisees}>
              <Input id="profile-advisees" inputMode="numeric" dir="ltr" value={values.advisees} onChange={set('advisees')} />
            </FormField>
          </div>
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">{form.research}</legend>
            {research.map((row, index) => {
              const number = index + 1
              return (
                <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_10rem_auto]">
                  <Input
                    aria-label={format(form.researchTitle, { number })}
                    maxLength={300}
                    value={row.title}
                    onChange={(event) => updateResearch(index, 'title', event.target.value)}
                  />
                  <Input
                    aria-label={format(form.researchYear, { number })}
                    inputMode="numeric"
                    dir="ltr"
                    value={row.year}
                    onChange={(event) => updateResearch(index, 'year', event.target.value)}
                  />
                  <NativeSelect
                    aria-label={format(form.researchKind, { number })}
                    value={row.kind}
                    onChange={(event) => updateResearch(index, 'kind', event.target.value)}
                  >
                    {RESEARCH_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {copy.kinds[kind]}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={format(form.removeResearch, { number })}
                    onClick={() => setResearch((current) => current.filter((_, i) => i !== index))}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              )
            })}
            {research.length < 50 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setResearch((current) => [...current, { title: '', year: String(new Date().getUTCFullYear()), kind: 'journal' }])
                }
              >
                <Plus aria-hidden="true" className="size-4" />
                {form.addResearch}
              </Button>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {dict.academics.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {dict.academics.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function LimitDialog({ profile, onClose, onChanged }: { profile: FacultyProfile; onClose: () => void; onChanged: () => Promise<void> }) {
  const { dict, format } = useI18n()
  const copy = dict.academics.faculty.limitForm
  const [limit, setLimit] = useState(String(profile.workloadLimit))
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!validHours(limit) || Number(limit) < 1) return setError(copy.invalid)
    setSubmitting(true)
    try {
      await apiRequest(`/faculty/${profile.userId}/workload-limit`, { method: 'PUT', body: { workloadLimit: limit.trim() } })
      toast.success(copy.saved)
      await onChanged()
      onClose()
    } catch {
      setError(dict.academics.failed)
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{format(copy.title, { name: profile.name })}</DialogTitle>
          </DialogHeader>
          <FormField id="workload-limit" label={copy.limit} error={error || undefined}>
            <Input id="workload-limit" inputMode="decimal" dir="ltr" value={limit} onChange={(event) => setLimit(event.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {dict.academics.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {dict.academics.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
