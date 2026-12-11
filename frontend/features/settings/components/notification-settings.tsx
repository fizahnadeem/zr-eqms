'use client'

import { useCallback, useEffect, useState } from 'react'
import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useSession } from '@/features/auth/session-context'
import { DEFAULT_NOTIFICATIONS, NOT_SENT_YET, type NotificationSettings } from '@/features/settings/options'
import { apiRequest } from '@/lib/api/browser-client'
import { useI18n } from '@/lib/i18n/i18n-context'

type NotificationKey = keyof NotificationSettings

/**
 * Email choices. Signed in (phase 11): kept on the server (GET/PUT /v1/me/notification-preferences), so they follow
 * the person to every browser, and the reminder jobs read them. Demo mode: kept in this form only.
 */
export function NotificationSettingsForm() {
  const { dict } = useI18n()
  const copy = dict.settings.notifications
  const live = useSession() !== null
  const [values, setValues] = useState<NotificationSettings | null>(live ? null : DEFAULT_NOTIFICATIONS)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (!live) return
    try {
      setValues(await apiRequest<NotificationSettings>('/me/notification-preferences'))
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    }
  }, [live])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  if (loadFailed) return <ErrorState onRetry={() => void load()} />
  if (!values) return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>

  const options: { key: NotificationKey; label: string; description: string }[] = [
    { key: 'evidenceExpiry', label: copy.evidenceExpiry, description: copy.evidenceExpiryDescription },
    { key: 'auditDue', label: copy.auditDue, description: copy.auditDueDescription },
    { key: 'earlyWarnings', label: copy.earlyWarnings, description: copy.earlyWarningsDescription },
    { key: 'weeklyDigest', label: copy.weeklyDigest, description: copy.weeklyDigestDescription },
  ]

  function handleToggle(key: NotificationKey, checked: boolean) {
    setValues((current) => (current ? { ...current, [key]: checked } : current))
    setSaved(false)
    setSaveFailed(false)
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!live || !values) return setSaved(true)
    setSaving(true)
    try {
      setValues(await apiRequest<NotificationSettings>('/me/notification-preferences', { method: 'PUT', body: values }))
      setSaved(true)
    } catch {
      setSaveFailed(true)
    } finally {
      setSaving(false)
    }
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
              {NOT_SENT_YET.has(option.key) && <p className="text-xs text-muted-foreground">{copy.notSentYet}</p>}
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
        <Button type="submit" disabled={saving}>
          {dict.settings.saveButton}
        </Button>
        {saved && (
          <p role="status" className="text-sm text-muted-foreground">
            {live ? copy.savedLive : dict.settings.saved}
          </p>
        )}
        {saveFailed && (
          <p role="alert" className="text-sm text-destructive">
            {copy.saveFailed}
          </p>
        )}
      </div>
    </form>
  )
}
