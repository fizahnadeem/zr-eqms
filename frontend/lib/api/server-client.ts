// Server-side client for the FastAPI service (architecture 2.4 step 2). Adds the proxy secret the API requires.
// Import only from route handlers, server components and server actions: it reads PROXY_SECRET.

const PROXY_SECRET_HEADER = 'x-proxy-secret'
const REQUEST_TIMEOUT_MS = 5000

export class ApiUnavailableError extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = 'ApiUnavailableError'
  }
}

function readConfig() {
  if (typeof window !== 'undefined') throw new Error('server-client must not run in the browser')
  const baseUrl = process.env.API_URL
  const secret = process.env.PROXY_SECRET
  if (!baseUrl || !secret) throw new ApiUnavailableError('api_not_configured')
  return { baseUrl, secret }
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const { baseUrl, secret } = readConfig()
  const headers = new Headers(init.headers)
  headers.set(PROXY_SECRET_HEADER, secret)
  try {
    return await fetch(new URL(path, baseUrl), {
      ...init,
      headers,
      cache: 'no-store',
      signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    throw new ApiUnavailableError('api_unreachable')
  }
}
