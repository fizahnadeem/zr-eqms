import { NextResponse, type NextRequest } from 'next/server'

/**
 * Nonce-based Content-Security-Policy for every page (security review O-2, phase 11). A fresh nonce per request;
 * Next.js reads it from the request's policy and puts it on its own scripts, and the theme script gets it from the
 * root layout (`x-nonce`). 'strict-dynamic' lets those scripts load the app's chunks; no other script runs, inline
 * or injected. Styles keep 'unsafe-inline' because components set style attributes, which nonces do not cover.
 * The API proxy and static files are not pages; next.config.mjs gives the API a policy that allows nothing.
 */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID())
  const development = process.env.NODE_ENV === 'development'
  const policy = contentSecurityPolicy(nonce, development)

  const headers = new Headers(request.headers)
  headers.set('x-nonce', nonce)
  headers.set('Content-Security-Policy', policy)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', policy)
  return response
}

export function contentSecurityPolicy(nonce: string, development = false): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${development ? ' ws: wss:' : ''}`,
    "object-src 'none'",
    // Named explicitly (ZAP, security review 2026-12) rather than left to fall back to default-src.
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export const config = {
  matcher: [
    {
      // Pages only: not the API proxy, Next's static files or files from public/.
      source: '/((?!api/|_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|ico|webp|txt|xml|json)$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
}
