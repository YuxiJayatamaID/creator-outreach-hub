/**
 * Follow-up cadence — the business rule for WHEN to re-engage a creator who
 * hasn't replied to an outbound message.
 *
 * Cadence (counted from the first outbound contact of the current silent
 * streak — i.e. the first outbound message after the creator's last reply):
 *   - Follow-up #1 at day 3
 *   - Follow-up #2 at day 7
 *   - Follow-up #3 at day 10
 *   - Follow-up #4 at day 14 (final)
 *
 * The sequence resets when the creator replies: the next outbound message
 * starts a fresh 3/7/10/14 sequence, because the conversation moved on.
 *
 * Each stage carries its own "personality" — the same core re-engagement ask,
 * rephrased so a creator who ignored an earlier nudge gets a fresh angle
 * instead of a carbon copy.
 *
 * NOTE: This is a PROPOSED rule (per knowledge/business/11_OPEN_BUSINESS_DECISIONS.md
 * §8 "Follow-up rules"). The values here can be tuned without touching any
 * Power Automate / outbox flow.
 */

/** Days at which follow-up stages 1..4 become due (from first outbound contact). */
export const FOLLOWUP_CADENCE_DAYS: readonly number[] = [3, 7, 10, 14]

/** Total number of follow-up stages (1..4). */
export const FOLLOWUP_STAGE_COUNT = FOLLOWUP_CADENCE_DAYS.length

/** A follow-up stage (0 = none / not due). */
export type FollowUpStage = 0 | 1 | 2 | 3 | 4

/** Human-friendly label for a stage. */
export const FOLLOWUP_STAGE_LABEL: Record<FollowUpStage, string> = {
  0: '—',
  1: '1st follow-up',
  2: '2nd follow-up',
  3: '3rd follow-up',
  4: 'Final follow-up',
}

/** Personality / template copy per stage. `{name}` and `{campaign}` are filled at use. */
export interface FollowUpPersonality {
  subject: string
  body: string
}

export const FOLLOWUP_PERSONALITIES: Record<Exclude<FollowUpStage, 0>, FollowUpPersonality> = {
  1: {
    subject: 'Following up on {campaign}',
    body:
      'Hi {name},\n\nJust checking in on my last message about {campaign} — still keen? Happy to send over details whenever you\'re ready.\n\nBest,\nAlex',
  },
  2: {
    subject: 'Re: {campaign} — still interested?',
    body:
      'Hi {name},\n\nCircling back once more on {campaign}. No rush at all — but if you\'re still interested, I\'d love to get the details over to you. Just let me know.\n\nBest,\nAlex',
  },
  3: {
    subject: '{campaign} — one last check-in',
    body:
      'Hi {name},\n\nI know things get busy, so this is just a gentle nudge about {campaign}. If you\'d like to move forward, reply here and I\'ll get you set up right away.\n\nBest,\nAlex',
  },
  4: {
    subject: '{campaign} — closing the loop',
    body:
      'Hi {name},\n\nThis is my final check-in on {campaign} — if I don\'t hear back, I\'ll assume you\'re not interested for now and I\'ll stop messaging. You\'re always welcome to reach out in the future.\n\nBest,\nAlex',
  },
}

/**
 * Which follow-up is due next for a thread.
 *
 * @param outboundCount number of outbound messages in the current silent
 *   streak: the initial contact plus any follow-ups already sent. A thread
 *   with 1 outbound message is due for follow-up #1 at day 3.
 * @param daysSinceFirstContact days elapsed since the first outbound message
 *   of the current streak.
 * @returns the follow-up stage (1..4) that is due now, or 0 when none is due
 *   (too early, or all 4 follow-ups have already been sent).
 */
export function dueFollowUpStage(
  outboundCount: number,
  daysSinceFirstContact: number,
): FollowUpStage {
  if (!Number.isFinite(outboundCount) || !Number.isFinite(daysSinceFirstContact)) return 0
  if (outboundCount < 1 || daysSinceFirstContact < 0) return 0
  // Next follow-up number = how many outbound messages already went out.
  if (outboundCount > FOLLOWUP_STAGE_COUNT) return 0
  const stage = outboundCount as Exclude<FollowUpStage, 0>
  return daysSinceFirstContact >= FOLLOWUP_CADENCE_DAYS[stage - 1] ? stage : 0
}

/**
 * Map a stage to the idle-day threshold at which it becomes due.
 * Returns null for stage 0.
 */
export function followUpThresholdForStage(stage: FollowUpStage): number | null {
  if (stage === 0) return null
  return FOLLOWUP_CADENCE_DAYS[stage - 1]
}

/** Convenience: full cadence table for display. */
export const FOLLOWUP_CADENCE_TABLE = FOLLOWUP_CADENCE_DAYS.map((days, i) => ({
  stage: (i + 1) as FollowUpStage,
  label: FOLLOWUP_STAGE_LABEL[(i + 1) as FollowUpStage],
  dueAfterDays: days,
}))
