import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadCompanyAuth } from './useCompanyAuth'

afterEach(() => vi.unstubAllGlobals())
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('company authentication boundary', () => {
  it('does not request an identity when company sign-in is disabled', async () => {
    const fetch = vi.fn().mockResolvedValue(json({ configured: false }))
    vi.stubGlobal('fetch', fetch)
    expect(await loadCompanyAuth()).toEqual({ status: 'disabled' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('shows sign-in for an expired or missing server session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ configured: true })).mockResolvedValueOnce(json({}, 401)))
    expect(await loadCompanyAuth()).toEqual({ status: 'signed-out' })
  })
  it('uses the verified server identity and same-origin cookies', async () => {
    const user = { id: 'synthetic-ms-identity', name: 'PIC uji', email: 'pic@example.invalid' }
    const fetch = vi.fn().mockResolvedValueOnce(json({ configured: true })).mockResolvedValueOnce(json({ user, csrfToken: 'synthetic-csrf' }))
    vi.stubGlobal('fetch', fetch)
    expect(await loadCompanyAuth()).toEqual({ status: 'signed-in', user, csrfToken: 'synthetic-csrf', companyReaderConfigured: false })
    expect(fetch).toHaveBeenLastCalledWith('/api/auth/me', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }))
  })
  it('does not fall back to demo on a broken authentication service', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({}, 503)))
    await expect(loadCompanyAuth()).rejects.toThrow('belum bisa diperiksa')
  })
  it('enables the read view only with a verified server reader flag', async () => {
    const user = { id: 'synthetic-ms-identity', name: 'PIC uji' }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ configured: true })).mockResolvedValueOnce(json({ user, csrfToken: 'synthetic-csrf', companyReaderConfigured: true })))
    expect(await loadCompanyAuth()).toMatchObject({ status: 'signed-in', companyReaderConfigured: true })
  })
  it('rejects an incomplete server session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ configured: true })).mockResolvedValueOnce(json({ user: { id: 'A', name: 'Uji' } })))
    await expect(loadCompanyAuth()).rejects.toThrow('Sesi Microsoft tidak valid')
  })
})
