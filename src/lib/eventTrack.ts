import { fetchLiveUseeRows } from './useeBridge'
import { CHIP_ORDER, deriveChip, type ChipStatus } from './useeStatus'
import { USEE_CREATOR_SAMPLE } from '../data/useeSample'

/**
 * eventTrack — READ-ONLY performance signal (usee) used to overlay the inbox.
 *
 * Enabled on deployed environments (staging AND production) via the Cloudflare
 * build-time branch variable. It is purely read-only (it only fetches the usee
 * API / bundled snapshot) and never writes. There is no VITE_ flag that can be
 * set accidentally; the gate is the actual build branch (CF_PAGES_BRANCH).
 *
 * Data comes from the same read-only usee API the snapshot is built from
 * (analytics.v_employee_creator_monthly WHERE pic=alex).
 *
 * LATENCY STRATEGY: the live usee query can take 20–40s. To keep the UI
 * instant AND accurate, we seed from the bundled snapshot on first access (no
 * waiting), then refresh from the live API in the background and notify
 * subscribers when it lands. Both sources are read-only.
 */

export const EVENT_TRACK_ENABLED =
  import.meta.env.CF_PAGES_BRANCH === 'staging' ||
  import.meta.env.CF_PAGES_BRANCH === 'master'

export interface PerfSignal {
  handle: string
  month?: string
  gmv: number
  /** Previous full month GMV (for month-over-month context). */
  prevGmv?: number
  orders: number
  videos: number
  /** Previous full month videos. */
  prevVideos?: number
  liveStreams: number
  showcaseProducts: number
  chip: ChipStatus
  /** Optional matched outreach email from the real USEE DB. */
  contact?: string
}

type RowSource = { creator: string; month?: string; gmv: number; prev_gmv?: number; video_gmv: number; live_gmv: number; videos: number; prev_videos?: number; live_streams: number; showcase_products: number; orders: number; followers: number; contact?: string }

const toSignal = (r: RowSource): PerfSignal => ({
  handle: r.creator.toLowerCase(),
  month: r.month,
  gmv: r.gmv,
  prevGmv: r.prev_gmv || 0,
  orders: r.orders,
  videos: r.videos,
  prevVideos: r.prev_videos || 0,
  liveStreams: r.live_streams,
  showcaseProducts: r.showcase_products,
  chip: deriveChip(r).status,
  contact: r.contact || undefined,
})

/** Build a deduped (per handle, highest GMV) sorted list from raw rows. */
function buildFromRows(rows: RowSource[]): PerfSignal[] {
  const best = new Map<string, PerfSignal>()
  for (const r of rows) {
    const sig = toSignal(r)
    const prev = best.get(sig.handle)
    if (!prev || sig.gmv > prev.gmv) best.set(sig.handle, sig)
  }
  const arr = [...best.values()]
  arr.sort((a, b) => {
    const ci = CHIP_ORDER.indexOf(a.chip) - CHIP_ORDER.indexOf(b.chip)
    if (ci !== 0) return ci
    return b.gmv - a.gmv
  })
  return arr
}

const snapshotRows = (): RowSource[] => USEE_CREATOR_SAMPLE

let cache: Map<string, PerfSignal> | null = null
let rowsCache: PerfSignal[] | null = null
let lastRefreshAt = 0
let pollTimer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()

function notify() {
  for (const fn of listeners) fn()
}

export function subscribePerf(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Test/session helper: reset module state so suites start clean. */
export function resetEventTrackState() {
  cache = null
  rowsCache = null
  lastRefreshAt = 0
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  listeners.clear()
}

/** Seed caches from snapshot if not yet present. */
function ensureSeeded() {
  if (cache && rowsCache) return
  const rows = buildFromRows(snapshotRows())
  const m = new Map<string, PerfSignal>()
  for (const sig of rows) m.set(sig.handle, sig)
  cache = m
  rowsCache = rows
}

/** Fetch live rows (debounced ≥10s) and replace caches; safe to call repeatedly. */
async function refreshLive() {
  const now = Date.now()
  if (now - lastRefreshAt < 10_000) return
  lastRefreshAt = now
  try {
    const rows = await fetchLiveUseeRows()
    if (rows && rows.length > 0) {
      const list = buildFromRows(rows)
      const m = new Map<string, PerfSignal>()
      for (const sig of list) m.set(sig.handle, sig)
      cache = m
      rowsCache = list
      notify()
    }
  } catch {
    /* keep snapshot */
  }
}

/** True when the document is visible and focused enough to refresh (never
 *  blocks; defaults to true when the API isn't available). */
function isVisible(): boolean {
  if (typeof document === 'undefined') return true
  return !document.hidden
}

/**
 * Refresh now, but only if the tab is visible. When hidden we skip the network
 * call entirely — the value never shows, so fetching is pure waste (and the
 * usee call can hold for ~45s). On returning to the tab the visibilitychange
 * handler below triggers a catch-up refresh.
 */
function refreshLiveIfVisible() {
  if (isVisible()) void refreshLive()
}

/** Start a repeating background refresh (near-real-time stages). Safe to call
 *  multiple times — only one timer runs. Cleared by resetEventTrackState.
 *  The poll is visibility-aware: it pauses while the tab is hidden and catches
 *  up on focus, so backgrounded tabs don't burn network/edge requests. */
export function startPerfPolling(intervalMs = 60_000) {
  if (pollTimer || typeof setInterval !== 'function') return
  pollTimer = setInterval(() => refreshLiveIfVisible(), intervalMs)
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (isVisible()) refreshLiveIfVisible()
    })
  }
}

export function fetchPerfByHandle(): Promise<Map<string, PerfSignal>> {
  ensureSeeded()
  void refreshLive()
  return Promise.resolve(cache!)
}

export function fetchPerfRows(): Promise<PerfSignal[]> {
  ensureSeeded()
  void refreshLive()
  return Promise.resolve(rowsCache!)
}
