import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleSampleMonitorProxy, type SampleMonitorProxyContext } from './sampleMonitorProxy'

function makeCtx(overrides: Partial<SampleMonitorProxyContext> = {}): SampleMonitorProxyContext {
  return {
    request: new Request('https://alexmuharrom.web.id/api/v1/sample-requests?limit=5'),
    env: { MONITOR_API_URL: 'http://monitor.local/api/v1' },
    params: { path: ['sample-requests'] },
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sampleMonitorProxy (production /api/v1/* edge)', () => {
  it('passes through upstream 401 as JSON (unauthenticated)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401 })),
    )
    const res = await handleSampleMonitorProxy(makeCtx())
    expect(res.status).toBe(401)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'invalid_token' })
  })

  it('passes through upstream 200 as JSON (authenticated)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 })))
    const c = makeCtx({
      request: new Request('https://x/api/v1/sample-requests', { headers: { Authorization: 'Bearer tok' } }),
    })
    const res = await handleSampleMonitorProxy(c)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ data: [] })
  })

  it('forwards the user Authorization JWT to the upstream API', async () => {
    let seen = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input, init) => {
        seen = new Headers((init as RequestInit)?.headers).get('Authorization') ?? ''
        return new Response('{}', { status: 200 })
      }),
    )
    await handleSampleMonitorProxy(
      makeCtx({
        request: new Request('https://x/api/v1/sample-requests', { headers: { Authorization: 'Bearer real-jwt' } }),
      }),
    )
    expect(seen).toBe('Bearer real-jwt')
  })

  it('returns 502 JSON when upstream is unreachable (never HTML)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('upstream down') }))
    const res = await handleSampleMonitorProxy(makeCtx())
    expect(res.status).toBe(502)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'monitor_unreachable' })
  })

  it('returns 503 JSON when MONITOR_API_URL is not configured', async () => {
    const res = await handleSampleMonitorProxy(makeCtx({ env: {} }))
    expect(res.status).toBe(503)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'monitor_not_configured' })
  })

  it('returns 405 JSON for non-GET', async () => {
    const res = await handleSampleMonitorProxy(
      makeCtx({ request: new Request('https://x/api/v1/sample-requests', { method: 'POST' }) }),
    )
    expect(res.status).toBe(405)
    expect(res.headers.get('content-type')).toContain('application/json')
  })

  it('preserves query string to upstream', async () => {
    let seenUrl = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        seenUrl = String(input)
        return new Response('[]', { status: 200 })
      }),
    )
    await handleSampleMonitorProxy(makeCtx({ request: new Request('https://x/api/v1/sample-requests?limit=7&status=PENDING') }))
    expect(seenUrl).toContain('?limit=7&status=PENDING')
  })
})
