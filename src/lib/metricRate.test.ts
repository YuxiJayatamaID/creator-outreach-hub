import { describe, expect, it } from 'vitest'
import { clampedPct } from './metricRate'

describe('clampedPct', () => {
  it('returns a normal percentage with one decimal', () => {
    expect(clampedPct(50, 100)).toBe(50)
    expect(clampedPct(1, 3)).toBe(33.3)
  })

  it('clamps >100% results down to 100 (data quirk guard)', () => {
    expect(clampedPct(40, 38)).toBe(100)
    expect(clampedPct(120, 100)).toBe(100)
    expect(clampedPct(5, 2)).toBe(100)
  })

  it('returns 0 when the denominator is 0 or negative', () => {
    expect(clampedPct(10, 0)).toBe(0)
    expect(clampedPct(10, -1)).toBe(0)
  })

  it('handles zero numerator', () => {
    expect(clampedPct(0, 100)).toBe(0)
  })
})
