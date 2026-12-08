'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { ErrorState } from '@/components/shared/error-state'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { platformRequest } from '@/features/platform/api'
import type { PlatformUniversity } from '@/features/platform/types'
import type { SsoConfig, SsoConfigInput, SsoMode, SsoProvider } from '@/features/sso/types'
import { ApiError } from '@/lib/api/browser-client'
import { formatDate, formatDateTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

const PROVIDERS: SsoProvider[] = ['entra', 'google', 'oidc']
const MODES: SsoMode[] = ['off', 'optional', 'required']

/** AUTH-3: one university's single sign-on, set up by the Super Admin only. The client secret is write-only. */
export function SsoCard({ university }: { university: PlatformUniversity }) {
  const { dict } = useI18n()
  const copy = dict.platform.sso
  const [config, setConfig] = useState<SsoConfig | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const path = `/universities/${university.id}/sso`

  const load = useCallback(async () => {
    try {
      setConfig(await platformRequest<SsoConfig | null>(path))
      setState('ready')
    } catch {
      setState('failed')
    }
  }, [path])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>
          <h2>{copy.title}</h2>
        </CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {state === 'failed' && <ErrorState onRetry={() => void load()} />}
        {state === 'loading' && <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>}
        {state === 'ready' && (
          <>
            {config && <SsoStatus config={config} path={path} onChanged={setConfig} />}
            <SsoForm
              // A new key after each save re-reads the saved set-up into the form.
              key={config?.updatedAt ?? 'new'}
              config={config}
              path={path}
              onSaved={setConfig}
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}

function SsoStatus({ config, path, onChanged }: { config: SsoConfig; path: string; onChanged: (c: SsoConfig | null) => void }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.platform.sso
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)

  async function setMode(mode: SsoMode) {
    setBusy(true)
    try {
      onChanged(await platformRequest<SsoConfig>(`${path}/mode`, { method: 'PUT', body: { mode } }))
      toast.success(copy.modeSaved)
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : ''
      toast.error(code === 'sso_not_proven' ? copy.notProven : code === 'plan_required' ? copy.planRequired : copy.modeFailed)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    try {
      await platformRequest<void>(path, { method: 'DELETE' })
      toast.success(copy.removed)
      setRemoving(false)
      onChanged(null)
    } catch {
      toast.error(copy.removeFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 rounded-md border border-border p-4">
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">{copy.redirectUri}</dt>
          <dd className="font-mono text-xs break-all">{config.redirectUri}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.endpointHosts}</dt>
          <dd className="font-mono text-xs break-all">{config.endpointHosts.join(', ')}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.secret}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            {config.secretSetAt ? format(copy.secretSetOn, { date: formatDate(config.secretSetAt.slice(0, 10), locale) }) : copy.secretMissing}
            {config.secretExpiresOn && (
              <span className="text-muted-foreground">{format(copy.secretEnds, { date: formatDate(config.secretExpiresOn, locale) })}</span>
            )}
            {config.secretExpiring && <StatusBadge tone="warning">{copy.secretExpiring}</StatusBadge>}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{copy.lastSuccess}</dt>
          <dd>{config.lastSuccessAt ? formatDateTime(config.lastSuccessAt, locale) : copy.never}</dd>
        </div>
      </dl>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{copy.mode}</legend>
        <div className="flex flex-wrap gap-2" role="group">
          {MODES.map((mode) => (
            <Button
              key={mode}
              type="button"
              size="sm"
              variant={config.mode === mode ? 'default' : 'outline'}
              aria-pressed={config.mode === mode}
              disabled={
                busy ||
                config.mode === mode ||
                (mode !== 'off' && !config.planAllows) ||
                (mode === 'required' && !config.lastSuccessAt)
              }
              onClick={() => void setMode(mode)}
            >
              {copy.modes[mode]}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{copy.modeHelp}</p>
        {!config.planAllows && <p className="text-xs text-muted-foreground">{copy.planRequired}</p>}
        {config.planAllows && !config.lastSuccessAt && <p className="text-xs text-muted-foreground">{copy.notProven}</p>}
      </fieldset>
      <p className="text-xs text-muted-foreground">{copy.realProviderNote}</p>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setRemoving(true)}>
        {copy.remove}
      </Button>
      {removing && (
        <Dialog open onOpenChange={setRemoving}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{copy.removeTitle}</DialogTitle>
              <DialogDescription>{copy.removeBody}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRemoving(false)}>
                {dict.common.cancel}
              </Button>
              <Button type="button" variant="destructive" disabled={busy} onClick={() => void remove()}>
                {copy.removeConfirm}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

function SsoForm({ config, path, onSaved }: { config: SsoConfig | null; path: string; onSaved: (c: SsoConfig) => void }) {
  const { dict } = useI18n()
  const copy = dict.platform.sso
  const [provider, setProvider] = useState<SsoProvider>(config?.provider ?? 'entra')
  const [tenant, setTenant] = useState(config?.tenant ?? '')
  const [hostedDomain, setHostedDomain] = useState(config?.hostedDomain ?? '')
  const [issuer, setIssuer] = useState(config?.provider === 'oidc' ? config.issuer : '')
  const [clientId, setClientId] = useState(config?.clientId ?? '')
  const [secret, setSecret] = useState('')
  const [secretEnds, setSecretEnds] = useState(config?.secretExpiresOn ?? '')
  const [domains, setDomains] = useState((config?.domains ?? []).join(', '))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body: SsoConfigInput = {
      provider,
      tenant: provider === 'entra' ? tenant.trim() || null : null,
      hostedDomain: provider === 'google' ? hostedDomain.trim() || null : null,
      issuer: provider === 'oidc' ? issuer.trim() || null : null,
      clientId: clientId.trim(),
      clientSecret: secret || null,
      secretExpiresOn: secretEnds || null,
      domains: domains
        .split(/[\s,]+/)
        .map((domain) => domain.trim())
        .filter(Boolean),
    }
    if (!body.clientId || body.domains.length === 0 || (!config && !body.clientSecret)) {
      setError(copy.problems.missing)
      return
    }
    setError('')
    setSaving(true)
    try {
      onSaved(await platformRequest<SsoConfig>(path, { method: 'PUT', body }))
      toast.success(copy.saved)
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : ''
      setError(copy.problems[code as keyof typeof copy.problems] ?? copy.problems.failed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="sso-provider" label={copy.provider}>
          <NativeSelect id="sso-provider" value={provider} onChange={(event) => setProvider(event.target.value as SsoProvider)}>
            {PROVIDERS.map((kind) => (
              <option key={kind} value={kind}>
                {copy.providers[kind]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {provider === 'entra' && (
          <FormField id="sso-tenant" label={copy.tenant} hint={copy.tenantHint}>
            <Input id="sso-tenant" value={tenant} autoComplete="off" onChange={(event) => setTenant(event.target.value)} />
          </FormField>
        )}
        {provider === 'google' && (
          <FormField id="sso-hosted-domain" label={copy.hostedDomain} hint={copy.hostedDomainHint}>
            <Input id="sso-hosted-domain" value={hostedDomain} onChange={(event) => setHostedDomain(event.target.value)} />
          </FormField>
        )}
        {provider === 'oidc' && (
          <FormField id="sso-issuer" label={copy.issuer} hint={copy.issuerHint}>
            <Input id="sso-issuer" type="url" value={issuer} onChange={(event) => setIssuer(event.target.value)} />
          </FormField>
        )}
        <FormField id="sso-client-id" label={copy.clientId}>
          <Input id="sso-client-id" value={clientId} autoComplete="off" onChange={(event) => setClientId(event.target.value)} />
        </FormField>
        <FormField id="sso-client-secret" label={copy.clientSecret} hint={config?.secretSet ? copy.clientSecretKeep : copy.clientSecretHint}>
          <Input
            id="sso-client-secret"
            type="password"
            autoComplete="new-password"
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
          />
        </FormField>
        <FormField id="sso-secret-ends" label={copy.secretEndsOn} hint={copy.secretEndsHint}>
          <Input id="sso-secret-ends" type="date" value={secretEnds} onChange={(event) => setSecretEnds(event.target.value)} />
        </FormField>
        <FormField id="sso-domains" label={copy.domains} hint={copy.domainsHint}>
          <Input id="sso-domains" value={domains} onChange={(event) => setDomains(event.target.value)} />
        </FormField>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={saving}>
        {config ? copy.save : copy.create}
      </Button>
    </form>
  )
}
