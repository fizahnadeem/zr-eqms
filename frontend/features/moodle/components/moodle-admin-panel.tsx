'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { ErrorState } from '@/components/shared/error-state'
import { FormField } from '@/components/shared/form-field'
import { NativeSelect } from '@/components/shared/native-select'
import { StatusBadge } from '@/components/shared/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { moodleError, type MoodleConnection, type StudentField } from '@/features/moodle/types'
import { ApiError, apiRequest } from '@/lib/api/browser-client'
import { formatDateTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

const PATH = '/integrations/moodle'

/** Phase 11, slice 10: the University Admin connects the university's Moodle site. The token is write-only. */
export function MoodleAdminPanel() {
  const { dict, format, locale } = useI18n()
  const copy = dict.moodle
  const [connection, setConnection] = useState<MoodleConnection | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [baseUrl, setBaseUrl] = useState('')
  const [token, setToken] = useState('')
  const [studentField, setStudentField] = useState<StudentField>('idnumber')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const show = useCallback((next: MoodleConnection) => {
    setConnection(next)
    setBaseUrl(next.baseUrl)
    setStudentField(next.studentField)
    setState('ready')
  }, [])

  const load = useCallback(async () => {
    setState('loading')
    try {
      show(await apiRequest<MoodleConnection>(PATH))
    } catch {
      setState('error')
    }
  }, [show])

  useEffect(() => {
    // Loading from the API is the effect's purpose; state updates happen after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  if (state === 'error') return <ErrorState onRetry={() => void load()} />
  if (state === 'loading' || !connection) {
    return <p aria-busy="true" className="text-sm text-muted-foreground">{dict.common.loading}</p>
  }

  const explain = (failure: unknown) => {
    const code = moodleError(failure instanceof ApiError ? failure.code : null)
    return code ? copy.errors[code as keyof typeof copy.errors] : copy.failed
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!baseUrl.trim()) return setError(copy.errors.moodle_url_invalid)
    if (!connection?.connected && !token.trim()) return setError(copy.errors.moodle_token_required)
    setBusy(true)
    try {
      const body = { baseUrl: baseUrl.trim(), studentField, ...(token.trim() ? { token: token.trim() } : {}) }
      show(await apiRequest<MoodleConnection>(PATH, { method: 'PUT', body }))
      setToken('')
      setError(undefined)
      toast.success(copy.admin.saved)
    } catch (failure) {
      setError(explain(failure))
    } finally {
      setBusy(false)
    }
  }

  async function handleTest() {
    setBusy(true)
    try {
      show(await apiRequest<MoodleConnection>(`${PATH}/test`, { method: 'POST' }))
      setError(undefined)
      toast.success(copy.admin.tested)
    } catch (failure) {
      setError(explain(failure))
    } finally {
      setBusy(false)
    }
  }

  async function handleDisconnect() {
    setBusy(true)
    try {
      await apiRequest(PATH, { method: 'DELETE' })
      setConfirming(false)
      setToken('')
      show({ connected: false, baseUrl: '', studentField: 'idnumber', siteName: '', release: '', missingFunctions: [], checkedAt: null, updatedBy: '' })
      toast.success(copy.admin.disconnected)
    } catch {
      toast.error(copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid max-w-5xl gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]" data-testid="moodle-admin">
      <div className="space-y-5">
        <div className="space-y-2">
          <h2 className="font-medium">{copy.admin.title}</h2>
          <p className="text-sm text-muted-foreground">{copy.admin.description}</p>
        </div>
        <section aria-label={copy.admin.title} className="space-y-2 rounded-lg border border-border p-4 text-sm">
          {connection.connected ? (
            <>
              <p className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={connection.missingFunctions.length ? 'warning' : 'success'}>
                  {connection.missingFunctions.length ? copy.admin.statusIncomplete : copy.admin.statusConnected}
                </StatusBadge>
                <span>{format(copy.admin.connectedTo, { site: connection.siteName || connection.baseUrl, release: connection.release || '?' })}</span>
              </p>
              {connection.checkedAt && (
                <p className="text-muted-foreground">
                  {format(copy.admin.checked, { date: formatDateTime(connection.checkedAt, locale), name: connection.updatedBy })}
                </p>
              )}
              {connection.missingFunctions.length ? (
                <div>
                  <p>{copy.admin.missing}</p>
                  <ul className="list-disc ps-5 font-mono text-xs" dir="ltr">
                    {connection.missingFunctions.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-muted-foreground">{copy.admin.allFunctions}</p>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">{copy.admin.notConnected}</p>
          )}
        </section>
        <form onSubmit={handleSave} noValidate className="space-y-4">
          <FormField id="moodle-url" label={copy.admin.url}>
            <Input id="moodle-url" dir="ltr" type="url" inputMode="url" value={baseUrl} maxLength={300} placeholder="https://lms.university.edu" onChange={(event) => setBaseUrl(event.target.value)} />
          </FormField>
          <FormField id="moodle-token" label={copy.admin.token} hint={copy.admin.tokenHint}>
            <Input id="moodle-token" dir="ltr" type="password" autoComplete="off" value={token} maxLength={200} onChange={(event) => setToken(event.target.value)} />
          </FormField>
          <FormField id="moodle-field" label={copy.admin.studentField}>
            <NativeSelect id="moodle-field" value={studentField} onChange={(event) => setStudentField(event.target.value as StudentField)}>
              <option value="idnumber">{copy.admin.fields.idnumber}</option>
              <option value="username">{copy.admin.fields.username}</option>
            </NativeSelect>
          </FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{busy ? copy.admin.saving : copy.admin.save}</Button>
            {connection.connected && (
              <>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void handleTest()}>{copy.admin.test}</Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirming(true)}>{copy.admin.disconnect}</Button>
              </>
            )}
          </div>
          {confirming && (
            <div role="alertdialog" aria-labelledby="moodle-disconnect" className="space-y-3 rounded-lg border border-destructive/40 p-4 text-sm">
              <p id="moodle-disconnect">{copy.admin.confirmDisconnect}</p>
              <div className="flex gap-2">
                <Button type="button" variant="destructive" disabled={busy} onClick={() => void handleDisconnect()}>{copy.admin.disconnect}</Button>
                <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>{dict.common.cancel}</Button>
              </div>
            </div>
          )}
        </form>
      </div>
      <aside className="space-y-2 text-sm">
        <h3 className="font-medium">{copy.admin.setupTitle}</h3>
        <ol className="list-decimal space-y-2 ps-5 text-muted-foreground">
          {copy.admin.setup.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </aside>
    </div>
  )
}
