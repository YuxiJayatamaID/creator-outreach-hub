import { describe, expect, it } from 'vitest'
import {
  buildContactHistory,
  buildReAttemptDraft,
  buildSpreadSchedule,
  classifyColdReach,
  COLD_DAILY_CAP,
  REATTEMPT_AFTER_DAYS,
  RECENT_PITCH_WINDOW_DAYS,
  WARM_DAILY_CAP,
} from './spamSafeSchedule'

const DAY = 24 * 60 * 60 * 1000
const now = new Date('2026-12-06T12:00:00Z')

function iso(daysAgo: number, hour = 10): string {
  return new Date(now.getTime() - daysAgo * DAY).toISOString().replace(/T..:..:../, `T${String(hour).padStart(2, '0')}:00:00`)
}

describe('classifyColdReach', () => {
  it('returns new when there is no history', () => {
    expect(classifyColdReach(undefined, now)).toBe('new')
  })

  it('returns new when never pitched', () => {
    expect(classifyColdReach({ hasInboundReply: false }, now)).toBe('new')
  })

  it('returns replied when the creator replied', () => {
    expect(classifyColdReach({ lastOutboundAt: iso(5), hasInboundReply: true }, now)).toBe('replied')
  })

  it('holds when pitched within window but under re-attempt threshold', () => {
    expect(
      classifyColdReach({ lastOutboundAt: iso(3), hasInboundReply: false }, now),
    ).toBe('hold')
    expect(
      classifyColdReach(
        { lastOutboundAt: iso(REATTEMPT_AFTER_DAYS - 1), hasInboundReply: false },
        now,
      ),
    ).toBe('hold')
  })

  it('re-attempts when pitched >= threshold and no reply', () => {
    expect(
      classifyColdReach(
        { lastOutboundAt: iso(REATTEMPT_AFTER_DAYS), hasInboundReply: false },
        now,
      ),
    ).toBe('re_attempt')
    expect(
      classifyColdReach(
        { lastOutboundAt: iso(20), hasInboundReply: false },
        now,
      ),
    ).toBe('re_attempt')
  })

  it('treats pitches older than the window as new', () => {
    expect(
      classifyColdReach(
        { lastOutboundAt: iso(RECENT_PITCH_WINDOW_DAYS + 1), hasInboundReply: false },
        now,
      ),
    ).toBe('new')
  })
})

describe('buildContactHistory', () => {
  it('keys outbound on toAddress and inbound on fromAddress', () => {
    const hist = buildContactHistory([
      { direction: 'outbound', toAddress: 'sarah@x.com', sentAt: iso(10) },
      { direction: 'inbound', fromAddress: 'SARAH@x.com ', receivedAt: iso(5) },
      { direction: 'outbound', toAddress: 'jane@x.com', sentAt: iso(3) },
    ])
    const sarah = hist.get('sarah@x.com')
    expect(sarah?.hasInboundReply).toBe(true)
    expect(sarah?.lastOutboundAt).toBe(iso(10))
    expect(hist.get('jane@x.com')?.hasInboundReply).toBe(false)
  })

  it('keeps the most recent outbound timestamp', () => {
    const hist = buildContactHistory([
      { direction: 'outbound', toAddress: 'a@x.com', sentAt: iso(20) },
      { direction: 'outbound', toAddress: 'A@x.com', sentAt: iso(2) },
    ])
    expect(hist.get('a@x.com')?.lastOutboundAt).toBe(iso(2))
  })
})

describe('buildReAttemptDraft', () => {
  it('produces a short, non-committal follow-up', () => {
    const d = buildReAttemptDraft('@sarahbeauty')
    expect(d.subject).toContain('sarah')
    expect(d.body).toContain('circling back')
    expect(d.body).not.toMatch(/\d+%|15K|100–200/)
  })
})

describe('buildSpreadSchedule (auto-spread)', () => {
  it('stagger warm sends across a single day within cap', () => {
    const items = Array.from({ length: WARM_DAILY_CAP }, () => ({ stream: 'warm' as const }))
    const { times, daysWarm } = buildSpreadSchedule(items, now)
    expect(times).toHaveLength(WARM_DAILY_CAP)
    expect(daysWarm).toBe(1)
    // times strictly increasing, all same calendar day
    for (let i = 1; i < times.length; i++) {
      expect(new Date(times[i]).getTime()).toBeGreaterThan(new Date(times[i - 1]).getTime())
    }
    expect(new Date(times[0]).toDateString()).toBe(now.toDateString())
  })

  it('rolls over to the next day once the daily cap is exceeded', () => {
    const items = Array.from({ length: WARM_DAILY_CAP + 1 }, () => ({ stream: 'warm' as const }))
    const { times, daysWarm } = buildSpreadSchedule(items, now)
    expect(daysWarm).toBe(2)
    const day0 = new Date(times[0]).toDateString()
    const day1 = new Date(times[WARM_DAILY_CAP]).toDateString()
    expect(day1).not.toBe(day0)
  })

  it('applies a lower cap for cold stream', () => {
    const items = Array.from({ length: COLD_DAILY_CAP + 1 }, () => ({ stream: 'cold' as const }))
    const { daysCold } = buildSpreadSchedule(items, now)
    expect(daysCold).toBe(2)
  })

  it('mixes streams independently', () => {
    const items = [
      { stream: 'warm' as const },
      { stream: 'cold' as const },
      { stream: 'warm' as const },
    ]
    const { times, daysWarm, daysCold } = buildSpreadSchedule(items, now)
    expect(times).toHaveLength(3)
    expect(daysWarm).toBe(1)
    expect(daysCold).toBe(1)
  })

  it('never schedules before the anchor (now)', () => {
    const items = Array.from({ length: 5 }, () => ({ stream: 'warm' as const }))
    const { times } = buildSpreadSchedule(items, now)
    for (const t of times) expect(new Date(t).getTime()).toBeGreaterThanOrEqual(now.getTime())
  })

  it('honors a user stagger override but never below the safe floor', () => {
    const items = Array.from({ length: 3 }, () => ({ stream: 'warm' as const }))
    // requested 1 minute → clamped to 2
    const { times: clamped } = buildSpreadSchedule(items, now, { warmStaggerMin: 1 })
    expect(new Date(clamped[1]).getTime() - new Date(clamped[0]).getTime()).toBeGreaterThanOrEqual(2 * 60_000)
    // requested 10 minutes → used as-is
    const { times: wide } = buildSpreadSchedule(items, now, { warmStaggerMin: 10 })
    expect(new Date(wide[1]).getTime() - new Date(wide[0]).getTime()).toBe(10 * 60_000)
    // requested 0 → default 3
    const { times: def } = buildSpreadSchedule(items, now, { warmStaggerMin: 0 })
    expect(new Date(def[1]).getTime() - new Date(def[0]).getTime()).toBe(3 * 60_000)
  })

  it('honors a warmDailyCap override (no daily throttle) and stays consecutive', () => {
    const items = Array.from({ length: WARM_DAILY_CAP + 5 }, () => ({ stream: 'warm' as const }))
    const { times, daysWarm } = buildSpreadSchedule(items, now, {
      warmDailyCap: Number.MAX_SAFE_INTEGER,
      warmStaggerMin: 5,
    })
    expect(daysWarm).toBe(1)
    for (let i = 1; i < times.length; i++) {
      expect(new Date(times[i]).getTime()).toBeGreaterThan(new Date(times[i - 1]).getTime())
    }
    expect(new Date(times[1]).getTime() - new Date(times[0]).getTime()).toBe(5 * 60_000)
  })
})
