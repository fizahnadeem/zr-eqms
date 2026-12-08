'use client'

import { ExternalLink } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { FormField } from '@/components/shared/form-field'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Committee, Policy, TransparencySettings } from '@/features/governance/types'
import { transparencyPath } from '@/features/governance/utils'
import { apiRequest } from '@/lib/api/browser-client'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

interface PanelProps {
  settings: TransparencySettings
  policies: Policy[]
  committees: Committee[]
  onChanged: () => Promise<void>
}

/**
 * GOV-1: the university's public /transparency/{slug} page, off by default. An administrator switches it on and
 * sets the contact; what appears on it is what approvers published.
 */
export function PublicPagePanel({ settings, policies, committees, onChanged }: PanelProps) {
  const { dict, format } = useI18n()
  const g = dict.governance
  const copy = g.publicPage
  const { canAdminister } = usePermissions()
  const [contact, setContact] = useState(settings.contact ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const path = transparencyPath(settings.slug)
  const shownPolicies = policies.filter((policy) => policy.published && policy.current).length
  const shownCommittees = committees.filter((committee) => committee.published).length

  async function save(enabled: boolean) {
    const value = contact.trim()
    if (enabled && !value) return setError(copy.contactRequired)
    if (value && !EMAIL.test(value)) return setError(copy.badEmail)
    setError('')
    setBusy(true)
    try {
      await apiRequest('/governance/transparency', { method: 'PUT', body: { enabled, contact: value || null } })
      toast.success(copy.savedToast)
      await onChanged()
    } catch {
      setError(g.failed)
    } finally {
      setBusy(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void save(settings.enabled)
  }

  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-sm text-muted-foreground">{copy.description}</p>
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge tone={settings.enabled ? 'success' : 'neutral'}>{settings.enabled ? copy.enabled : copy.disabled}</StatusBadge>
        <p className="text-sm tabular-nums">{format(copy.showing, { policies: shownPolicies, committees: shownCommittees })}</p>
      </div>
      <p className="text-sm">
        <span className="text-muted-foreground">{copy.address}: </span>
        <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{path}</code>
      </p>
      {settings.enabled && (
        <a href={path} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-brand underline-offset-4 hover:underline">
          {copy.open}
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      )}
      {canAdminister ? (
        <form onSubmit={handleSubmit} noValidate className="space-y-3 rounded-lg border border-border bg-card p-4">
          <FormField id="transparency-contact" label={copy.contact} hint={copy.contactHint} error={error || undefined}>
            <Input
              id="transparency-contact"
              type="email"
              maxLength={320}
              value={contact}
              onChange={(event) => setContact(event.target.value)}
            />
          </FormField>
          <div className="flex flex-wrap gap-2">
            {settings.enabled ? (
              <>
                <Button type="submit" size="sm" disabled={busy}>
                  {g.save}
                </Button>
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void save(false)}>
                  {copy.turnOff}
                </Button>
              </>
            ) : (
              <Button type="button" size="sm" disabled={busy} onClick={() => void save(true)}>
                {copy.turnOn}
              </Button>
            )}
          </div>
          {settings.updatedBy && <p className="text-xs text-muted-foreground">{format(copy.updatedBy, { name: settings.updatedBy })}</p>}
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">{copy.adminOnly}</p>
      )}
    </div>
  )
}
