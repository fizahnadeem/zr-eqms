'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useSession } from '@/features/auth/session-context'
import type { ProfileSettings } from '@/features/settings/options'
import { useI18n } from '@/lib/i18n/i18n-context'
import { ROLE_IDS } from '@/lib/permissions'
import { useEqmsStore } from '@/lib/store/eqms-store'

export function ProfileForm() {
  const { dict } = useI18n()
  const copy = dict.settings.profile
  const roleLabels = dict.settings.access.roles
  const session = useSession()
  const storeRole = useEqmsStore((state) => state.role)
  const role = session?.role ?? storeRole
  // Signed in: the person's own name and address. Demo mode: empty.
  const [values, setValues] = useState<ProfileSettings>({ name: session?.name ?? '', email: session?.email ?? '', role })
  const [saved, setSaved] = useState(false)

  function updateField<K extends keyof Pick<ProfileSettings, 'name' | 'email'>>(key: K, value: ProfileSettings[K]) {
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
        <div className="space-y-2">
          <Label htmlFor="profile-name">{copy.name}</Label>
          <Input
            id="profile-name"
            value={values.name}
            onChange={(event) => updateField('name', event.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="profile-email">{copy.email}</Label>
          <Input
            id="profile-email"
            type="email"
            value={values.email}
            onChange={(event) => updateField('email', event.target.value)}
            required
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="profile-role">{copy.role}</Label>
          <select
            id="profile-role"
            value={role}
            disabled
            aria-describedby="profile-role-note"
            className="h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground disabled:opacity-100"
          >
            {ROLE_IDS.map((role) => (
              <option key={role} value={role}>
                {roleLabels[role]}
              </option>
            ))}
          </select>
          <p id="profile-role-note" className="text-sm text-muted-foreground">
            {copy.roleNote}
          </p>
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
