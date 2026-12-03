// Same-origin proxy from the browser to the private API (architecture 2.4 step 2). Adapted from the
// recruitment-screening agent. Adds the proxy secret and the caller's address; anything a caller sends in
// those headers is dropped first, so they can only come from here.

const DROP_REQUEST = new Set([
  'connection',
  'content-length',
  'forwarded',
  'host',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
  'x-proxy-client-ip',
  'x-proxy-secret',
  'x-real-ip',
])
const DROP_RESPONSE = new Set(['connection', 'content-encoding', 'content-length', 'keep-alive', 'transfer-encoding', 'set-cookie'])

/** The caller as Caddy saw it: the last X-Forwarded-For entry, which our own proxy appended. */
function clientAddress(request: Request): string {
  return (request.headers.get('x-forwarded-for') ?? '').split(',').at(-1)?.trim() ?? ''
}

async function forward(request: Request, { params }: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const baseUrl = process.env.API_URL
  const secret = process.env.PROXY_SECRET
  if (!baseUrl || !secret) return Response.json({ error: 'api_unavailable' }, { status: 503 })

  const { path } = await params
  const { search } = new URL(request.url)
  const target = `${baseUrl.replace(/\/$/, '')}/v1/${path.map(encodeURIComponent).join('/')}${search}`

  const headers = new Headers()
  request.headers.forEach((value, name) => {
    if (!DROP_REQUEST.has(name)) headers.set(name, value)
  })
  headers.set('x-proxy-secret', secret)
  const client = clientAddress(request)
  if (client) headers.set('x-proxy-client-ip', client)

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  let upstream: Response
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      ...(hasBody ? { duplex: 'half' } : {}),
    } as RequestInit)
  } catch {
    return Response.json({ error: 'api_unavailable' }, { status: 502 })
  }

  const responseHeaders = new Headers()
  upstream.headers.forEach((value, name) => {
    if (!DROP_RESPONSE.has(name)) responseHeaders.set(name, value)
  })
  upstream.headers.getSetCookie().forEach((cookie) => responseHeaders.append('set-cookie', cookie))
  const empty = upstream.status === 204 || upstream.status === 304
  return new Response(empty ? null : upstream.body, { status: upstream.status, headers: responseHeaders })
}

export { forward as DELETE, forward as GET, forward as PATCH, forward as POST, forward as PUT }
