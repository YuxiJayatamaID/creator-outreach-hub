import { describe, expect, it } from 'vitest'
import {
  FOLLOWUP_CADENCE_DAYS,
  FOLLOWUP_PERSONALITIES,
  FOLLOWUP_STAGE_COUNT,
  dueFollowUpStage,
  followUpThresholdForStage,
} from './followUpCadence'

describe('followUpCadence', () => {
  it('defines cadence 3/7/10/14 with 4 stages', () => {
    expect(FOLLOWUP_CADENCE_DAYS).toEqual([3, 7, 10, 14])
    expect(FOLLOWUP_STAGE_COUNT).toBe(4)
  })

  it('returns stage 0 before the first threshold', () => {
    expect(dueFollowUpStage(1, 0)).toBe(0)
    expect(dueFollowUpStage(1, 2.9)).toBe(0)
  })

  it('uses outbound count as the next follow-up number', () => {
    // 1 outbound (initial contact) → follow-up #1 due at day 3.
    expect(dueFollowUpStage(1, 3)).toBe(1)
    // 2 outbound (initial + #1) → follow-up #2 due at day 7.
    expect(dueFollowUpStage(2, 6.9)).toBe(0)
    expect(dueFollowUpStage(2, 7)).toBe(2)
    // 3 outbound → follow-up #3 at day 10.
    expect(dueFollowUpStage(3, 10)).toBe(3)
    // 4 outbound → final follow-up at day 14.
    expect(dueFollowUpStage(4, 14)).toBe(4)
  })

  it('stops after the final follow-up', () => {
    expect(dueFollowUpStage(5, 100)).toBe(0)
    expect(dueFollowUpStage(0, 100)).toBe(0)
  })

  it('anchors on the first contact of the streak, not the last send', () => {
    // A thread contacted 20 days ago whose only follow-up went out
    // yesterday is still due for follow-up #2 (day 7 passed long ago).
    expect(dueFollowUpStage(2, 20)).toBe(2)
  })

  it('ignores invalid input', () => {
    expect(dueFollowUpStage(Number.NaN, 10)).toBe(0)
    expect(dueFollowUpStage(1, Number.NaN)).toBe(0)
    expect(dueFollowUpStage(1, -1)).toBe(0)
  })

  it('thresholds stay in sync with the cadence table', () => {
    for (let i = 0; i < FOLLOWUP_CADENCE_DAYS.length; i++) {
      const stage = (i + 1) as 1 | 2 | 3 | 4
      expect(followUpThresholdForStage(stage)).toBe(FOLLOWUP_CADENCE_DAYS[i])
    }
    expect(followUpThresholdForStage(0)).toBeNull()
  })

  it('provides a distinct personality for every stage', () => {
    expect(Object.keys(FOLLOWUP_PERSONALITIES).length).toBe(4)
    const bodies = new Set<string>()
    for (const [stage, p] of Object.entries(FOLLOWUP_PERSONALITIES)) {
      expect(Number(stage)).toBeGreaterThan(0)
      expect(p.subject.length).toBeGreaterThan(0)
      expect(p.body.length).toBeGreaterThan(0)
      expect(p.body).toContain('{name}')
      bodies.add(p.body)
    }
    expect(bodies.size).toBe(4)
  })
})
