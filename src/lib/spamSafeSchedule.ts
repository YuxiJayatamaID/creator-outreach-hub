/**
 * Spam-safe scheduling + dedup for bulk outreach blasts.
 *
 * Centralizes the two "waktu tenggat" rules approved for the Hub:
 *
 * 1. Auto-spread — one click queues everything; the system spreads sends across
 *    days (scheduledAt) so we never blast everyone at once and the user never
 *    has to re-click. Warm replies (existing conversations) are capped lower
 *    than cold outreach.
 * 2. Dedup / re-attempt — never send the *same cold email twice*. A creator who
 *    was cold-pitched recently is held (or re-attempted after a window) instead
 *    of receiving a duplicate cold copy. Nobody is ever dropped.
 *
 * Pure functions only — no I/O, so this is fully unit-testable.
 */

export const WARM_DAILY_CAP = 35
export const COLD_DAILY_CAP = 18
export const WARM_STAGGER_MIN = 3
export const COLD_STAGGER_MIN = 5
export const MIN_STAGGER_MIN = 2

/** A cold pitch within this many days counts as "already messaged". */
export const RECENT_PITCH_WINDOW_DAYS = 30
/** A cold-pitched creator with no reply is re-attempted after this many days. */
export const REATTEMPT_AFTER_DAYS = 14

const DAY_MS = 24 * 60 * 60 * 1000

export type SpamStream = 'warm' | 'cold'

// ---------------------------------------------------------------------------
// Auto-spread schedule
// ---------------------------------------------------------------------------

export interface SpreadItem {
  stream: SpamStream
}

export interface SpreadOptions {
  /** Stagger minutes for warm replies. Clamped to >= MIN_STAGGER_MIN (default 3). */
  warmStaggerMin?: number
  /** Stagger minutes for cold outreach. Clamped to >= MIN_STAGGER_MIN (default 5). */
  coldStaggerMin?: number
  /** Override the warm daily cap (sends per day). Defaults to WARM_DAILY_CAP. */
  warmDailyCap?: number
  /** Override the cold daily cap (sends per day). Defaults to COLD_DAILY_CAP. */
  coldDailyCap?: number
}

export interface SpreadResult {
  /** scheduledAt ISO per item (index-aligned). Always populated. */
  times: string[]
  /** Total distinct days spanned per stream (>= 1). */
  daysWarm: number
  daysCold: number
}

function clampStagger(min: number, fallback: number): number {
  const v = Number.isFinite(min) ? min : fallback
  return Math.max(MIN_STAGGER_MIN, v > 0 ? v : fallback)
}

/**
 * Assign each queued item a scheduledAt time such that no stream exceeds its
 * daily cap and sends within a day are staggered. Counter resets each day, so a
 * big batch rolls over to the next day(s) automatically — no re-clicking.
 *
 * Anchor is the later of (now, today 09:00) so sends never land in the past and
 * stay within business hours.
 */
export function buildSpreadSchedule(
  items: SpreadItem[],
  baseTime: Date = new Date(),
  opts: SpreadOptions = {},
): SpreadResult {
  const startOfDay = new Date(baseTime)
  startOfDay.setHours(9, 0, 0, 0)
  const anchorMs = Math.max(baseTime.getTime(), startOfDay.getTime())

  const warmStaggerMs = clampStagger(opts.warmStaggerMin ?? 0, WARM_STAGGER_MIN) * 60_000
  const coldStaggerMs = clampStagger(opts.coldStaggerMin ?? 0, COLD_STAGGER_MIN) * 60_000
  const warmDailyCap = opts.warmDailyCap ?? WARM_DAILY_CAP
  const coldDailyCap = opts.coldDailyCap ?? COLD_DAILY_CAP

  const counters = { warm: 0, cold: 0 }
  const times: string[] = []
  let daysWarm = 1
  let daysCold = 1

  for (const item of items) {
    if (item.stream === 'warm') {
      const dayIdx = Math.floor(counters.warm / warmDailyCap)
      const slot = counters.warm % warmDailyCap
      counters.warm++
      daysWarm = Math.max(daysWarm, dayIdx + 1)
      times.push(new Date(anchorMs + dayIdx * DAY_MS + slot * warmStaggerMs).toISOString())
    } else {
      const dayIdx = Math.floor(counters.cold / coldDailyCap)
      const slot = counters.cold % coldDailyCap
      counters.cold++
      daysCold = Math.max(daysCold, dayIdx + 1)
      times.push(new Date(anchorMs + dayIdx * DAY_MS + slot * coldStaggerMs).toISOString())
    }
  }

  return { times, daysWarm, daysCold }
}

// ---------------------------------------------------------------------------
// Dedup / re-attempt
// ---------------------------------------------------------------------------

export interface MsgLike {
  direction: 'inbound' | 'outbound'
  fromAddress?: string | null
  toAddress?: string | null
  sentAt?: string | null
  receivedAt?: string | null
}

export interface ContactHistory {
  /** ISO timestamp of the most recent outbound message to this address. */
  lastOutboundAt?: string
  /** True if we have ever received an inbound message from this address. */
  hasInboundReply: boolean
}

/**
 * Build a per-email contact history from a flat message list. Keyed by the
 * normalized (trimmed, lowercased) address: outbound keys on `toAddress`,
 * inbound on `fromAddress`.
 */
export function buildContactHistory(messages: MsgLike[]): Map<string, ContactHistory> {
  const map = new Map<string, ContactHistory>()
  for (const m of messages) {
    const raw = m.direction === 'outbound' ? m.toAddress : m.fromAddress
    if (!raw) continue
    const key = raw.trim().toLowerCase()
    const cur = map.get(key) ?? { hasInboundReply: false }
    if (m.direction === 'inbound') {
      cur.hasInboundReply = true
    } else {
      const t = m.sentAt ?? m.receivedAt ?? ''
      if (t && (!cur.lastOutboundAt || t > cur.lastOutboundAt)) cur.lastOutboundAt = t
    }
    map.set(key, cur)
  }
  return map
}

export type ColdDecision = 'new' | 're_attempt' | 'hold' | 'replied'

/**
 * Decide how to handle a *cold* target (no existing conversation) based on
 * whether/when we last pitched them and whether they ever replied.
 *
 * - `replied`     → they've replied; never send a cold copy (handle via thread).
 * - `new`          → no recent pitch; safe to send fresh cold outreach.
 * - `hold`         → pitched within the window but under the re-attempt
 *                    threshold — hold from *this* batch so we never send a
 *                    duplicate cold copy (they are re-attempted later / kept).
 * - `re_attempt`   → pitched >= REATTEMPT_AFTER_DAYS ago with no reply — eligible
 *                    for a re-attempt follow-up (a *different* message, not a
 *                    duplicate cold copy).
 */
export function classifyColdReach(history: ContactHistory | undefined, now: Date = new Date()): ColdDecision {
  if (!history || history.hasInboundReply) return history?.hasInboundReply ? 'replied' : 'new'
  if (!history.lastOutboundAt) return 'new'
  const ageDays = (now.getTime() - new Date(history.lastOutboundAt).getTime()) / DAY_MS
  if (ageDays < RECENT_PITCH_WINDOW_DAYS) {
    if (ageDays < REATTEMPT_AFTER_DAYS) return 'hold'
    return 're_attempt'
  }
  return 'new'
}

/**
 * Re-attempt message for a cold-pitched creator who never replied. Deliberately
 * light and non-committal (no invented numbers/commission) — it just re-opens
 * the conversation without repeating the original cold copy.
 */
export function buildReAttemptDraft(handle: string): { subject: string; body: string } {
  const name = (handle.replace(/^@/, '').trim() || 'there').split(/[\s_]+/)[0] || 'there'
  return {
    subject: `Hi ${name}, just checking in`,
    body:
      `Hi ${name}, it's Alex from our company — just circling back on my note about ` +
      `partnering on your TikTok Shop content.\n\n` +
      `If now's not a good time, no worries at all — just let me know and I'll stop ` +
      `reaching out. Otherwise I'd be glad to talk through how we could work together.\n\n` +
      `Best,\nAlex`,
  }
}

/** Short human label for a dedup decision (used in the + report). */
export function coldDecisionLabel(d: ColdDecision): string {
  switch (d) {
    case 'new':
      return 'new outreach'
    case 're_attempt':
      return 're-attempt (14+ days, no reply)'
    case 'hold':
      return 'held — messaged within 30 days (no duplicate cold copy)'
    case 'replied':
      return 'held — already replied (handle via their thread)'
  }
}
