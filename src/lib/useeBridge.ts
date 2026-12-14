import type { UseeCreatorSample } from '../data/useeSample'

/**
 * UseeBridge — READ-ONLY live bridge to the real USEE performance data.
 *
 * Preference order (all read-only, on any failure fall through):
 *   1. A read-only fetch function. The URL is environment-driven and empty by
 *      default, so live fetching is skipped and the bundled sample snapshot is
 *      used — the UI never breaks.
 *   2. bundled corrected snapshot — the UI never breaks.
 */

// Point these at your own deployment to re-enable live data. Empty (default)
// means "off": fetch returns nothing and the snapshot fallback is used.
const HUB_FN = import.meta.env.VITE_USEE_REAL_URL ?? ''
const HUB_MATCH_FN = import.meta.env.VITE_HUB_MATCH_URL ?? ''

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) ? n : 0
}

const toRows = (raw: unknown): UseeCreatorSample[] => {
  if (!Array.isArray(raw)) return []
  return raw.map((r) => {
    const x = r as any
    const gmv = num(x.gmv)
    return {
      creator: String(x.creator ?? ''),
      month: String(x.month ?? ''),
      gmv,
      prev_gmv: num(x.prev_gmv),
      video_gmv: num(x.video_gmv),
      live_gmv: num(x.live_gmv),
      videos: num(x.videos),
      prev_videos: num(x.prev_videos),
      live_streams: num(x.live_streams),
      showcase_products: num(x.showcase_products),
      orders: num(x.orders),
      followers: num(x.followers),
      contact: typeof x.contact === 'string' && x.contact.trim() ? x.contact.trim() : undefined,
    }
  })
}

async function fetchWithTimeout(url: string, ms = 4000): Promise<Response> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    return await fetch(url, { signal: ctl.signal })
  } finally {
    clearTimeout(t)
  }
}

/**
 * Short-TTL cache for live usee rows. The data itself refreshes daily, but the
 * edge function's cold start is slow (~30s). Rather than re-hit the network on
 * every poll/subscriber, we reuse the last successful fetch for a short window.
 * Read-only: this only caches values the bridge already fetched.
 */
const USEE_CACHE_TTL_MS = 60_000
let useeCache: { rows: UseeCreatorSample[]; at: number } | null = null

/** Try the real-USEE edge function; on any failure return null (snapshot fallback). */
export async function fetchLiveUseeRows(): Promise<UseeCreatorSample[] | null> {
  // Serve a recent successful fetch from cache — no network call.
  if (useeCache && Date.now() - useeCache.at < USEE_CACHE_TTL_MS) {
    return useeCache.rows
  }
  try {
    // The edge function's cold/gateway start is the slow part; the data itself
    // refreshes daily, so we give it a generous budget (up to ~2 min) and fall
    // back to the snapshot if it doesn't land. The UI is never blocked
    // (snapshot first) and updates the moment live data arrives.
    const res = await fetchWithTimeout(HUB_FN, 120_000)
    if (res.ok) {
      const payload = (await res.json()) as { ok?: boolean; rows?: unknown }
      if (payload?.ok && Array.isArray(payload.rows)) {
        const rows = toRows(payload.rows)
        if (rows.length > 0) {
          useeCache = { rows, at: Date.now() }
          return rows
        }
      }
    }
  } catch {
    /* fall through to snapshot */
  }
  return null
}

/** Clear the live-cache (used by tests / explicit refresh triggers). */
export function clearUseeCache() {
  useeCache = null
}

/** Epoch ms of the last successful live USEE sync, or null if none yet. */
export function getUseeLastSyncedAt(): number | null {
  return useeCache ? useeCache.at : null
}

export interface HubMatch {
  handle: string
  repliedAt?: string
  email?: string
}

/** Fetch reply/contact matches from the creator-hub DB for a set of handles.
 *  Read-only; on any failure returns [] (the UI just falls back to local
 *  conversation evidence). */
export async function fetchHubMatches(handles: string[]): Promise<HubMatch[]> {
  const unique = [...new Set(handles.map((h) => h.toLowerCase().replace(/^@/, '')).filter(Boolean))]
  if (unique.length === 0) return []
  try {
    const res = await postWithTimeout(HUB_MATCH_FN, 20_000, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ handles: unique }),
    })
    if (res.ok) {
      const payload = (await res.json()) as { ok?: boolean; matches?: HubMatch[] }
      if (payload?.ok && Array.isArray(payload.matches)) return payload.matches
    }
  } catch {
    /* ignore */
  }
  return []
}

async function postWithTimeout(url: string, ms: number, init?: RequestInit): Promise<Response> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: ctl.signal })
  } finally {
    clearTimeout(t)
  }
}
