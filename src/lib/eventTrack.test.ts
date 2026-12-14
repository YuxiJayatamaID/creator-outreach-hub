import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPerfByHandle, fetchPerfRows, resetEventTrackState, startPerfPolling, subscribePerf } from './eventTrack'
import { clearUseeCache } from './useeBridge'
import { CHIP_ORDER } from './useeStatus'

const fakeRow = (partial?: Record<string, unknown>) => ({
  creator: 'a_test_creator',
  gmv: 100,
  video_gmv: 0,
  live_gmv: 0,
  videos: 0,
  live_streams: 0,
  showcase_products: 0,
  orders: 0,
  followers: 0,
  ...partial,
})

beforeEach(() => {
  resetEventTrackState()
  clearUseeCache()
})
afterEach(() => {
  resetEventTrackState()
  clearUseeCache()
  vi.unstubAllGlobals()
})

describe('eventTrack — snapshot-first seeding', () => {
  it('seeds rows from the bundled snapshot (no network)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')))
    const rows = await fetchPerfRows()
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) {
      expect(r.handle.length).toBeGreaterThan(0)
      expect(r.gmv).toBeGreaterThanOrEqual(0)
      expect(r.orders).toBeGreaterThanOrEqual(0)
    }
    // Handles are unique (deduped).
    expect(new Set(rows.map((r) => r.handle)).size).toBe(rows.length)
  })

  it('sorts by chip order, then GMV descending within a chip', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')))
    const rows = await fetchPerfRows()
    for (let i = 1; i < rows.length; i++) {
      const prevChip = CHIP_ORDER.indexOf(rows[i - 1].chip)
      const chip = CHIP_ORDER.indexOf(rows[i].chip)
      expect(chip).toBeGreaterThanOrEqual(prevChip)
      if (chip === prevChip) {
        expect(rows[i].gmv).toBeLessThanOrEqual(rows[i - 1].gmv)
      }
    }
  })

  it('maps handle → signal consistently with rows', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')))
    const rows = await fetchPerfRows()
    const byHandle = await fetchPerfByHandle()
    expect(byHandle.get(rows[0].handle)).toEqual(rows[0])
  })
})

describe('eventTrack — live refresh', () => {
  it('dedupes by handle, keeping the highest GMV', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          rows: [fakeRow({ creator: 'low', gmv: 10 }), fakeRow({ creator: 'LOW', gmv: 500 })],
        }),
      }),
    )
    await fetchPerfRows()
    // Live refresh is async — wait for it to replace the snapshot cache.
    await new Promise((r) => setTimeout(r, 0))
    const rows = await fetchPerfRows()
    expect(rows).toHaveLength(1)
    expect(rows[0].handle).toBe('low')
    expect(rows[0].gmv).toBe(500)
  })

  it('notifies subscribers when live rows land', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, rows: [fakeRow({ creator: 'live_creator', gmv: 42 })] }),
      }),
    )
    const listener = vi.fn()
    const unsub = subscribePerf(listener)
    await fetchPerfRows()
    await new Promise((r) => setTimeout(r, 0))
    expect(listener).toHaveBeenCalled()
    unsub()
  })

  it('pauses live refresh while the tab is hidden (visibility guard)', async () => {
    // Simulate a hidden document so refreshLive is a no-op. We stub a minimal
    // `document` global (node test env has none) — no jsdom dependency needed.
    const listeners: Record<string, () => void> = {}
    const doc: { hidden: boolean; addEventListener: (t: string, f: () => void) => void } = {
      hidden: true,
      addEventListener: (type: string, fn: () => void) => {
        listeners[type] = fn
      },
    }
    vi.stubGlobal('document', doc)
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, rows: [] }) })
    vi.stubGlobal('fetch', fetchSpy)

    // Starting polling with a hidden tab (document.hidden = true) should NOT fire
    // a network request even after the interval elapses.
    startPerfPolling(5)
    await new Promise((r) => setTimeout(r, 40))
    expect(fetchSpy).not.toHaveBeenCalled()

    // Flipping visibility back should trigger a catch-up refresh.
    doc.hidden = false
    listeners['visibilitychange']?.()
    await new Promise((r) => setTimeout(r, 0))
    expect(fetchSpy).toHaveBeenCalled()
  })
})
