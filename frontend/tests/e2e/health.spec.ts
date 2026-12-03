import { expect, test } from './fixtures'

// Architecture 2.9 health probe. The Playwright server runs without an API, so web reports it as unavailable.
test.describe('health probe (phase 2)', () => {
  test('reports each component without revealing details', async ({ request }) => {
    const response = await request.get('/api/health')
    expect(response.status()).toBe(503)
    expect(await response.json()).toEqual({ status: 'degraded', web: 'ok', api: 'unavailable', database: 'unavailable' })
    expect(response.headers()['cache-control']).toContain('no-store')
  })
})
