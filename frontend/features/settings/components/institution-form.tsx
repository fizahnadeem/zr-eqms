'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ACADEMIC_YEAR_OPTIONS,
  DEFAULT_INSTITUTION,
  type InstitutionSettings,
  PROGRAM_OPTIONS,
  TIMEZONE_OPTIONS,
} from '@/features/settings/data'
import { useI18n } from '@/lib/i18n/i18n-context'

const SELECT_CLASS =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'

export function InstitutionForm() {
  const { dict } = useI18n()
  const copy = dict.settings.institution
  const [values, setValues] = useState<InstitutionSettings>(DEFAULT_INSTITUTION)
  const [saved, setSaved] = useState(false)

  function updateField<K extends keyof InstitutionSettings>(key: K, value: InstitutionSettings[K]) {
    setValues((current) => ({ ...current, [key]: value }))
    setSaved(false)
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaved(true)
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-xl space-y-6">
      <div className="space-y-1">
        <h3 className="font-medium">{copy.title}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="institution-name">{copy.name}</Label>
          <Input
            id="institution-name"
            value={values.institutionName}
            onChange={(event) => updateField('institutionName', event.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="institution-program">{copy.program}</Label>
          <select
            id="institution-program"
            value={values.program}
            onChange={(event) => updateField('program', event.target.value)}
            className={SELECT_CLASS}
          >
            {PROGRAM_OPTIONS.map((program) => (
              <option key={program} value={program}>
                {program}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="institution-year">{copy.academicYear}</Label>
          <select
            id="institution-year"
            value={values.academicYear}
            onChange={(event) => updateField('academicYear', event.target.value)}
            className={SELECT_CLASS}
          >
            {ACADEMIC_YEAR_OPTIONS.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="institution-timezone">{copy.timezone}</Label>
          <select
            id="institution-timezone"
            value={values.timezone}
            onChange={(event) => updateField('timezone', event.target.value)}
            className={SELECT_CLASS}
          >
            {TIMEZONE_OPTIONS.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit">{dict.settings.saveButton}</Button>
        {saved && (
          <p role="status" className="text-sm text-muted-foreground">
            {dict.settings.saved}
          </p>
        )}
      </div>
    </form>
  )
}
