import { describe, expect, it } from 'vitest'
import {
  classifyNextAction,
  FOLLOWUP_MAX_STAGE,
  highestPriorityEvent,
  type ClassifyState,
} from './eventClassifier'

function state(overrides: Partial<ClassifyState> = {}): ClassifyState {
  return {
    hadReply: false,
    newEvents: [],
    followupStage: 0,
    followupDue: false,
    reachedCap: false,
    ...overrides,
  }
}

describe('highestPriorityEvent', () => {
  it('returns null when no events', () => {
    expect(highestPriorityEvent([])).toBeNull()
  })

  it('picks the highest-priority event', () => {
    expect(highestPriorityEvent(['showcase'])).toBe('showcase')
    expect(highestPriorityEvent(['showcase', 'video_gmv'])).toBe('video_gmv')
    expect(highestPriorityEvent(['live_gmv', 'gmv_first'])).toBe('gmv_first')
    expect(highestPriorityEvent(['posting', 'showcase', 'video_gmv'])).toBe('video_gmv')
  })
})

describe('classifyNextAction', () => {
  it('rule 1: replied → stop, regardless of events/follow-up', () => {
    const act = classifyNextAction(
      state({ hadReply: true, newEvents: ['gmv_first'], followupDue: true }),
    )
    expect(act).toEqual({ type: 'stop' })
  })

  it('rule 2: new event wins over follow-up', () => {
    const act = classifyNextAction(
      state({ newEvents: ['posting'], followupDue: true, followupStage: 2 }),
    )
    expect(act).toEqual({ type: 'event', segment: 'posting' })
  })

  it('rule 2: highest priority event is chosen', () => {
    expect(classifyNextAction(state({ newEvents: ['showcase', 'video_gmv'] }))).toEqual({
      type: 'event',
      segment: 'video_gmv',
    })
  })

  it('rule 3: follow-up due advances to next stage', () => {
    expect(classifyNextAction(state({ followupStage: 1, followupDue: true }))).toEqual({
      type: 'followup',
      stage: 2,
    })
  })

  it('rule 4: hard cap reached → unresponsive', () => {
    expect(classifyNextAction(state({ followupStage: 4, followupDue: true }))).toEqual({
      type: 'unresponsive',
    })
    expect(classifyNextAction(state({ reachedCap: true, followupDue: true }))).toEqual({
      type: 'unresponsive',
    })
  })

  it('rule 5: nothing due → none', () => {
    expect(classifyNextAction(state())).toEqual({ type: 'none' })
    expect(classifyNextAction(state({ followupStage: 2, followupDue: false }))).toEqual({
      type: 'none',
    })
  })

  it('follow-up stage never exceeds the hard cap', () => {
    const act = classifyNextAction(
      state({ followupStage: FOLLOWUP_MAX_STAGE - 1, followupDue: true }),
    )
    expect(act).toEqual({ type: 'followup', stage: FOLLOWUP_MAX_STAGE })
  })
})
