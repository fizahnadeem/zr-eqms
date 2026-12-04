'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { DEFAULT_NOTIFICATIONS, type NotificationSettings } from '@/features/settings/options'
import { useI18n } from '@/lib/i18n/i18n-context'

type NotificationKey = keyof NotificationSettings

export function NotificationSettingsForm() {
  const { dict } = useI18n()
  const copy = dict.settings.notifications
  const [values, setValues] = useState<NotificationSettings>(DEFAULT_NOTIFICATIONS)
  const [saved, setSaved] = useState(false)

  const options: { key: NotificationKey; label: string; description: string }[] = [
    { key: 'evidenceExpiry', label: copy.evidenceExpiry, description: copy.evidenceExpiryDescription },
    { key: 'auditDue', label: copy.auditDue, description: copy.auditDueDescription },
    { key: 'earlyWarnings', label: copy.earlyWarnings, description: copy.earlyWarningsDescription },
    { key: 'weeklyDigest', label: copy.weeklyDigest, description: copy.weeklyDigestDescription },
  ]

  function handleToggle(key: NotificationKey, checked: boolean) {
    setValues((current) => ({ ...current, [key]: checked }))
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
      <ul className="divide-y divide-border rounded-lg border border-border">
        {options.map((option) => (
          <li key={option.key} className="flex items-start justify-between gap-4 p-4">
            <div className="min-w-0 space-y-1">
              <Label htmlFor={`notify-${option.key}`} className="font-medium">
                {option.label}
              </Label>
              <p className="text-sm leading-relaxed text-muted-foreground">{option.description}</p>
            </div>
            <Switch
              id={`notify-${option.key}`}
              checked={values[option.key]}
              onCheckedChange={(checked) => handleToggle(option.key, checked)}
            />
          </li>
        ))}
      </ul>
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
