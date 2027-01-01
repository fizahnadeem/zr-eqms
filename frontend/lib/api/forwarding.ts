// What the web server adds when it calls the private API on a caller's behalf (architecture 2.4 step 2). Pure
// functions, shared by the browser proxy (app/api/v1/[...path]/route.ts) and server pages (lib/api/server-client.ts),
// so the API's per-address rate limits count each visitor, not the web container.

export const PROXY_SECRET_HEADER = 'x-proxy-secret'
export const CLIENT_IP_HEADER = 'x-proxy-client-ip'

/** An IPv4 or IPv6 address as Caddy writes it; anything else is dropped rather than forwarded. */
const ADDRESS = /^[0-9A-Fa-f:.]{2,45}$/

interface HeaderReader {
  get(name: string): string | null
}

/**
 * The caller as Caddy saw it: the last X-Forwarded-For entry. Caddy's reverse_proxy (deploy/vm/Caddyfile and the
 * shared platform's eqms.caddy, neither with trusted_proxies) replaces whatever the client sent with the address it
 * accepted the connection from, so that entry is never client-supplied. Taking the last entry also stays right if
 * a trusted proxy is ever added in front, since each proxy appends.
 */
export function clientAddressFrom(headers: HeaderReader): string {
  const last = (headers.get('x-forwarded-for') ?? '').split(',').at(-1)?.trim() ?? ''
  return ADDRESS.test(last) ? last : ''
}

/**
 * Headers for a server-side API call: the caller's own headers, minus any proxy header they tried to set, plus the
 * proxy secret and the caller's address when there is one.
 */
export function apiRequestHeaders(init: HeadersInit | undefined, secret: string, clientAddress: string): Headers {
  const headers = new Headers(init)
  headers.delete(CLIENT_IP_HEADER)
  headers.set(PROXY_SECRET_HEADER, secret)
  if (clientAddress) headers.set(CLIENT_IP_HEADER, clientAddress)
  return headers
}

/** A public read (transparency page, survey link): found, busy (the API's 429), or "not found" for anything else. */
export type PublicRead<T> = { kind: 'found'; value: T } | { kind: 'rateLimited' } | { kind: 'missing' }

export async function readPublic<T>(response: Response): Promise<PublicRead<T>> {
  if (response.status === 429) return { kind: 'rateLimited' }
  if (!response.ok) return { kind: 'missing' }
  try {
    return { kind: 'found', value: (await response.json()) as T }
  } catch {
    return { kind: 'missing' }
  }
}
