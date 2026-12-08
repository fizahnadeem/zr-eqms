// Browser calls for the Super Admin console. Its session is a separate cookie with its own CSRF token, kept
// in memory here and never shared with the university client (lib/api/browser-client.ts).
import { ApiError } from '@/lib/api/browser-client'

let csrfToken: string | null = null

export function rememberPlatformCsrf(token: string | null | undefined) {
  if (token) csrfToken = token
}

async function send<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/v1/platform${path}`, { ...init, credentials: 'same-origin', cache: 'no-store' })
  } catch {
    throw new ApiError(0, 'network_error')
  }
  if (response.status === 204) return undefined as T
  const body = (await response.json().catch(() => ({}))) as { error?: string; fields?: string[] }
  if (!response.ok) {
    if (response.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/')) {
      // The console session ended (expired or signed out elsewhere): start again at sign-in.
      // A full page load: the console layout re-checks the session on the server.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/platform/sign-in')
    }
    throw new ApiError(response.status, body.error ?? 'unexpected_error', body.fields)
  }
  return body as T
}

async function refreshCsrf(): Promise<string> {
  const body = await send<{ csrfToken: string }>('/auth/csrf', { method: 'POST' })
  csrfToken = body.csrfToken
  return body.csrfToken
}

/** Like apiRequest, against /v1/platform: writes carry the console's CSRF token, refreshed once if stale. */
export async function platformRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; form?: FormData; anonymous?: boolean } = {},
): Promise<T> {
  const method = options.method ?? 'GET'
  const write = method !== 'GET' && !options.anonymous
  const json = options.body !== undefined
  const attempt = async (token: string | null) =>
    send<T>(path, {
      method,
      headers: {
        ...(json ? { 'content-type': 'application/json' } : {}),
        ...(write && token ? { 'x-csrf-token': token } : {}),
      },
      body: options.form ?? (json ? JSON.stringify(options.body) : undefined),
    })
  if (!write) return attempt(null)
  try {
    return await attempt(csrfToken ?? (await refreshCsrf()))
  } catch (error) {
    if (error instanceof ApiError && error.code === 'csrf_invalid') return attempt(await refreshCsrf())
    throw error
  }
}
