import { describe, expect, test } from 'vitest'
import { cadenceBucketForDays, ECOSYSTEM_GROUPS } from './templateEcosystem'

describe('template ecosystem cadence auto-pick', () => {
  test('buckets follow the 3 / 7 / 10+ day ladder', () => {
    // Day 3 bucket covers 0–3 days
    expect(cadenceBucketForDays(0).key).toBe('follow_up_day3')
    expect(cadenceBucketForDays(3).key).toBe('follow_up_day3')
    // Day 7 bucket covers 4–7 days
    expect(cadenceBucketForDays(4).key).toBe('follow_up_day7')
    expect(cadenceBucketForDays(7).key).toBe('follow_up_day7')
    // Day 10+ bucket covers anything beyond
    expect(cadenceBucketForDays(8).key).toBe('follow_up_day10')
    expect(cadenceBucketForDays(11).key).toBe('follow_up_day10')
    expect(cadenceBucketForDays(999).key).toBe('follow_up_day10')
  })

  test('always returns a bucket, even for non-finite/negative input', () => {
    expect(cadenceBucketForDays(NaN).key).toBe('follow_up_day3')
    expect(cadenceBucketForDays(-5).key).toBe('follow_up_day3')
    expect(cadenceBucketForDays(Infinity).key).toBe('follow_up_day10')
  })

  test('ecosystem groups cover every cadence + performance category', () => {
    const all = ECOSYSTEM_GROUPS.flatMap((g) => g.categories)
    expect(all).toContain('follow_up_day3')
    expect(all).toContain('follow_up_day7')
    expect(all).toContain('follow_up_day10')
    expect(all).toContain('showcase')
    expect(all).toContain('posting')
    expect(all).toContain('gmv')
  })
})
