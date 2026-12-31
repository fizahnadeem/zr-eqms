import { expect, test } from '@playwright/test'
import { CLIENT_IP_HEADER, PROXY_SECRET_HEADER, apiRequestHeaders, clientAddressFrom, readPublic } from '@/lib/api/forwarding'
import { dictionaries } from '@/lib/i18n/dictionaries'

// A plain reader, not Headers, so values Headers itself would refuse (line breaks) can be tried too.
const forwardedFor = (value: string | null) => ({ get: (name: string) => (name === 'x-forwarded-for' ? value : null) })

test.describe('server-side API calls forward the visitor (security review M1)', () => {
  test('the caller is the last X-Forwarded-For entry, the one Caddy wrote', () => {
    expect(clientAddressFrom(forwardedFor('203.0.113.7'))).toBe('203.0.113.7')
    expect(clientAddressFrom(forwardedFor('198.51.100.1, 203.0.113.7'))).toBe('203.0.113.7')
    expect(clientAddressFrom(forwardedFor(' 2001:db8::1 '))).toBe('2001:db8::1')
    expect(clientAddressFrom(forwardedFor('::ffff:192.0.2.10'))).toBe('::ffff:192.0.2.10')
  })

  test('no header, an empty entry, or anything that is not an address forwards nothing', () => {
    for (const value of [null, '', ' ', '203.0.113.7,', 'unknown', 'evil.example', '1.2.3.4\r\nx-proxy-secret: s', 'x'.repeat(60)]) {
      expect(clientAddressFrom(forwardedFor(value)), String(value)).toBe('')
    }
  })

  test('the secret and the address are set here; a caller cannot supply its own address', () => {
    const headers = apiRequestHeaders({ cookie: 'a=b', [CLIENT_IP_HEADER]: '10.0.0.1', [PROXY_SECRET_HEADER]: 'guess' }, 'secret', '203.0.113.7')
    expect(headers.get(PROXY_SECRET_HEADER)).toBe('secret')
    expect(headers.get(CLIENT_IP_HEADER)).toBe('203.0.113.7')
    expect(headers.get('cookie')).toBe('a=b')
  })

  test('without a known caller the address header is left out, never a stale or spoofed one', () => {
    const headers = apiRequestHeaders({ [CLIENT_IP_HEADER]: '10.0.0.1' }, 'secret', '')
    expect(headers.has(CLIENT_IP_HEADER)).toBe(false)
    expect(headers.get(PROXY_SECRET_HEADER)).toBe('secret')
    expect(apiRequestHeaders(undefined, 'secret', '').has(CLIENT_IP_HEADER)).toBe(false)
  })

  test('a public read is found, rate limited (429) or missing; only 429 is told apart', async () => {
    expect(await readPublic(Response.json({ university: 'U' }))).toEqual({ kind: 'found', value: { university: 'U' } })
    expect(await readPublic(Response.json({ error: 'rate_limited' }, { status: 429 }))).toEqual({ kind: 'rateLimited' })
    for (const status of [404, 403, 500, 503]) {
      expect(await readPublic(Response.json({}, { status })), String(status)).toEqual({ kind: 'missing' })
    }
    expect(await readPublic(new Response('not json', { status: 200 }))).toEqual({ kind: 'missing' })
  })

  test('the "try again later" words exist in every language', () => {
    for (const dict of Object.values(dictionaries)) {
      const copy = dict.common.rateLimited
      for (const text of [copy.title, copy.body, copy.retry]) expect(text.trim().length).toBeGreaterThan(0)
    }
    expect(dictionaries.ar.common.rateLimited.title).not.toBe(dictionaries.en.common.rateLimited.title)
  })
})
