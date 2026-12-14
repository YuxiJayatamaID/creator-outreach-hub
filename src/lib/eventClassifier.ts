/**
 * eventClassifier — pure logic for the event-track message classifier.
 *
 * Encapsulates the business rules locked in
 * `.opencode/plan/creator-outreach-event-track-PLAN.md` §3 (CLASSIFY):
 *
 *   1. If the creator has REPLIED (thread has inbound >= last outbound)
 *      → stop everything, send nothing (`stop`).
 *   2. If there is an unconsumed NEW event → send an EVENT message.
 *      Priority: GMV-first > video-GMV > live-GMV > posting > showcase.
 *      (This event "swallows" any pending follow-up; cadence resets.)
 *   3. Else if a follow-up is due (stage < 4) → send FOLLOW-UP for next stage.
 *   4. Else if stage >= 4 (hard cap) and no reply → `unresponsive` (terminal).
 *   5. Otherwise → no message (`none`).
 *
 * This module is intentionally PURE (no I/O, no Supabase) so the rules are
 * unit-testable in isolation and independent of any schema / deployment.
 */

export type EventSegment =
  | 'gmv_first'
  | 'video_gmv'
  | 'live_gmv'
  | 'posting'
  | 'showcase'

export const EVENT_PRIORITY: readonly EventSegment[] = [
  'gmv_first',
  'video_gmv',
  'live_gmv',
  'posting',
  'showcase',
]

export const FOLLOWUP_MAX_STAGE = 4 // hard cap: 0/3/7/10/14 (= stage 1..4)

export interface ClassifyState {
  /** Creator has replied since our last outbound message. */
  hadReply: boolean
  /** Unconsumed new events, ascending by priority (we pick the highest). */
  newEvents: EventSegment[]
  /** Current follow-up stage this creator is on (0 = none yet). */
  followupStage: number
  /** Whether a follow-up is due now (next_due_at <= now). */
  followupDue: boolean
  /** Whether the hard cap (stage 4) has been reached. */
  reachedCap: boolean
}

export type NextAction =
  | { type: 'stop' } // replied → cancel everything
  | { type: 'event'; segment: EventSegment }
  | { type: 'followup'; stage: number }
  | { type: 'unresponsive' } // terminal
  | { type: 'none' }

/** Pick the highest-priority unconsumed event, if any. */
export function highestPriorityEvent(events: EventSegment[]): EventSegment | null {
  for (const seg of EVENT_PRIORITY) {
    if (events.includes(seg)) return seg
  }
  return null
}

export function classifyNextAction(s: ClassifyState): NextAction {
  // 1. replied → stop everything
  if (s.hadReply) return { type: 'stop' }

  // 2. new event → event message (highest priority)
  const topEvent = highestPriorityEvent(s.newEvents)
  if (topEvent) return { type: 'event', segment: topEvent }

  // 4. hard cap reached → terminal stop
  if (s.reachedCap || s.followupStage >= FOLLOWUP_MAX_STAGE) {
    return { type: 'unresponsive' }
  }

  // 3. follow-up due → next stage
  if (s.followupDue) {
    return { type: 'followup', stage: s.followupStage + 1 }
  }

  // 5. nothing due
  return { type: 'none' }
}
