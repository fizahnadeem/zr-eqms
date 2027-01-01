// Browser calls to the API through the same-origin proxy (/api/v1). The session cookie is httpOnly; the CSRF
// token lives only in memory and is sent on every state-changing request (rule 3.4).

let csrfToken: string | null = null

/** Fired on 401/403: the session may have ended or changed in another tab. SessionProvider re-checks it. */
export const SESSION_CHECK_EVENT = 'eqms:session-check'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly fields: string[] = [],
    /** Seconds from the response's Retry-After header (429, 503), or null when it sent none. */
    readonly retryAfter: number | null = null,
  ) {
    super(code)
    this.name = 'ApiError'
  }
}

export function rememberCsrf(token: string | null | undefined) {
  if (token) csrfToken = token
}

async function refreshCsrf(): Promise<string> {
  const body = await send<{ csrfToken: string }>('/auth/csrf', { method: 'POST' })
  csrfToken = body.csrfToken
  return body.csrfToken
}

/** Retry-After as seconds: either delta-seconds or an HTTP date (RFC 9110 10.2.3). Null when absent or unreadable. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Number(trimmed)
  const at = Date.parse(trimmed)
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 1000))
}

async function send<T>(path: string, init: RequestInit, text = false): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, { ...init, credentials: 'same-origin', cache: 'no-store' })
  } catch {
    throw new ApiError(0, 'network_error')
  }
  if (response.status === 204) return undefined as T
  if (text && response.ok) return (await response.text()) as T
  const body = (await response.json().catch(() => ({}))) as { error?: string; fields?: string[] }
  if (!response.ok) {
    if ((response.status === 401 || response.status === 403) && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(SESSION_CHECK_EVENT))
    }
    throw new ApiError(response.status, body.error ?? 'unexpected_error', body.fields, parseRetryAfter(response.headers.get('retry-after')))
  }
  return body as T
}

/**
 * JSON request. Writes carry X-CSRF-Token; a stale token is refreshed once and the request retried.
 * `form` sends multipart data (file uploads). `anonymous` is for the two sign-in calls made before a session
 * exists (request a link, redeem it).
 */
export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; form?: FormData; anonymous?: boolean; text?: boolean } = {},
): Promise<T> {
  const method = options.method ?? 'GET'
  const write = method !== 'GET' && !options.anonymous
  const json = options.body !== undefined
  const attempt = async (token: string | null) =>
    send<T>(path, {
      method,
      // FormData sets its own multipart content type, boundary included.
      headers: {
        ...(json ? { 'content-type': 'application/json' } : {}),
        ...(write && token ? { 'x-csrf-token': token } : {}),
      },
      body: options.form ?? (json ? JSON.stringify(options.body) : undefined),
    }, options.text)
  if (!write) return attempt(null)
  try {
    return await attempt(csrfToken ?? (await refreshCsrf()))
  } catch (error) {
    if (error instanceof ApiError && error.code === 'csrf_invalid') return attempt(await refreshCsrf())
    throw error
  }
}
