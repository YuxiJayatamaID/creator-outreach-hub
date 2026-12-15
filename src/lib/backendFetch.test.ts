import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBackendFetch } from './backendFetch'

afterEach(() => { vi.unstubAllGlobals() })

describe('Rust backend transport', () => {
  function setup() {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:5174' } })
    const send = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>().mockResolvedValue(new Response('[]'))
    return { send, transport: createBackendFetch('https://project.supabase.co', undefined, send) }
  }

  it('preserves mutation bodies, JWT, query and Prefer through the Rust API', async () => {
    const { send, transport } = setup()
    await transport('https://project.supabase.co/rest/v1/outreach_threads?id=eq.4', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer user-token', Prefer: 'return=representation', 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: 'Collect product choice' }),
    })
    const sent = send.mock.calls[0][0] as Request
    expect(sent.url).toBe('http://localhost:5174/api/supabase/rest/v1/outreach_threads?id=eq.4')
    expect(sent.method).toBe('PATCH')
    expect(sent.headers.get('Authorization')).toBe('Bearer user-token')
    expect(sent.headers.get('Prefer')).toBe('return=representation')
    expect(await sent.json()).toEqual({ goal: 'Collect product choice' })
  })

  it('routes Edge Functions and binary attachment uploads, including Request input', async () => {
    const { send, transport } = setup()
    await transport(new Request('https://project.supabase.co/functions/v1/creators-proxy', { method: 'POST', body: '{}' }))
    expect((send.mock.calls[0][0] as Request).url).toContain('/api/supabase/functions/v1/creators-proxy')
    await transport('https://project.supabase.co/storage/v1/object/outreach-attachments/a.png', {
      method: 'POST', body: new Uint8Array([0, 128, 255]),
    })
    const sent = send.mock.calls[1][0] as Request
    expect(sent.url).toContain('/api/supabase/storage/v1/object/outreach-attachments/a.png')
    expect([...new Uint8Array(await sent.arrayBuffer())]).toEqual([0, 128, 255])
  })

  it('leaves Supabase Auth and unrelated services at their original origin', async () => {
    const { send, transport } = setup()
    for (const url of ['https://project.supabase.co/auth/v1/token?grant_type=password', 'https://other.example/rest/v1/data']) {
      await transport(url)
      expect((send.mock.calls[send.mock.calls.length - 1][0] as Request).url).toBe(url)
    }
  })

  it('preserves cancellation and response status/range headers', async () => {
    const { send, transport } = setup()
    const response = new Response('[]', { status: 206, headers: { 'Content-Range': '0-9/100' } })
    send.mockResolvedValue(response)
    const controller = new AbortController()
    expect(await transport('https://project.supabase.co/rest/v1/outreach_threads', { signal: controller.signal })).toBe(response)
    controller.abort()
    expect((send.mock.calls[0][0] as Request).signal.aborted).toBe(true)
  })

  it('rejects external backend destinations', () => {
    expect(() => createBackendFetch('https://project.supabase.co', 'https://other.example')).toThrow('same-origin')
    expect(() => createBackendFetch('https://project.supabase.co', '//other.example')).toThrow('same-origin')
  })
})
