/**
 * Security headers on every response (security review, phase 9). Caddy adds HSTS and the same basics at the edge;
 * these also hold behind the shared platform Caddy and for local `pnpm start`. The app loads nothing from other
 * origins: the API is reached through the same-origin /api proxy.
 *
 * Pages get a nonce-based Content-Security-Policy from proxy.ts (O-2, phase 11). Responses that are not pages (the
 * API proxy and the health probe) get a policy that allows nothing, since they are never meant to render.
 */
const apiContentSecurityPolicy = "default-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server for the web container (Dockerfile). `pnpm start` still works for local runs and Playwright.
  output: 'standalone',
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/api/:path*', headers: [{ key: 'Content-Security-Policy', value: apiContentSecurityPolicy }] },
    ]
  },
}

export default nextConfig
