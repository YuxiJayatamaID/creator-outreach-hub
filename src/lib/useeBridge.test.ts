import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearUseeCache, fetchLiveUseeRows } from './useeBridge'

afterEach(() => {
  clearUseeCache()
  vi.unstubAllGlobals()
})

describe('fetchLiveUseeRows', () => {
  it('maps raw rows to typed snapshot shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          rows: [
            { creator: 'A', gmv: '1.5', video_gmv: 1, live_gmv: 0, videos: 2, live_streams: 0, showcase_products: 3, orders: '4', followers: 5 },
          ],
        }),
      }),
    )
    const rows = await fetchLiveUseeRows()
    expect(rows).toHaveLength(1)
    expect(rows![0]).toEqual({
      creator: 'A',
      month: '',
      gmv: 1.5,
      prev_gmv: 0,
      video_gmv: 1,
      live_gmv: 0,
      videos: 2,
      prev_videos: 0,
      live_streams: 0,
      showcase_products: 3,
      orders: 4,
      followers: 5,
    })
  })

  it('returns null on HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }))
    expect(await fetchLiveUseeRows()).toBeNull()
  })

  it('returns null when the body is not an array', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ not: 'array' }) }))
    expect(await fetchLiveUseeRows()).toBeNull()
  })

  it('returns null on network rejection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    expect(await fetchLiveUseeRows()).toBeNull()
  })

  it('serves a recent successful fetch from cache (no second network call)', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        rows: [{ creator: 'A', gmv: 3, video_gmv: 0, live_gmv: 0, videos: 0, live_streams: 0, showcase_products: 0, orders: 0, followers: 0 }],
      }),
    })
    vi.stubGlobal('fetch', fetchSpy)

    const first = await fetchLiveUseeRows()
    expect(first).toHaveLength(1)
    // Within TTL → cache hit, fetch must NOT be called again.
    const second = await fetchLiveUseeRows()
    expect(second).toEqual(first)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })
})
