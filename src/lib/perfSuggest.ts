import type { ChipStatus } from './useeStatus'
import type { PerfContactState } from './perfState'

export interface NextStepSuggestion {
  /** Short stage badge (GMV / Posting / Showcase). */
  badge: string
  /** What to send — a phrase, not a decision. */
  copy: string
  /** Why now — the live USEE evidence. */
  reason: string
}

/**
 * Recommend a next outreach step from a creator's LIVE USEE stage + their
 * contact state.
 *
 * This is the "AI proposes — humans approve" surface: it only ever returns a
 * suggestion to show; it never sends anything and never writes.
 *
 * Returns null when there is nothing worth suggesting:
 *   - creator already replied (their thread is active — message through it);
 *   - creator is `not_started` (normal cold outreach, nothing special);
 *   - creator is archived and quiet (moved on; don't nag).
 */
export function recommendNextStep(chip: ChipStatus, contact: PerfContactState): NextStepSuggestion | null {
  if (contact === 'replied') return null
  if (chip === 'not_started') return null
  if (contact === 'archived') return null

  switch (chip) {
    case 'gmv':
      return {
        badge: 'GMV',
        copy: 'Send the GMV momentum follow-up',
        reason: 'creator is generating GMV right now',
      }
    case 'posting':
      return {
        badge: 'Posting',
        copy: 'Send the Posting / Ad-Code follow-up',
        reason: 'creator has gone live (video/LIVE)',
      }
    case 'showcase':
      return {
        badge: 'Showcase',
        copy: 'Send the Showcase product-list follow-up',
        reason: 'creator updated their showcase',
      }
    default:
      return null
  }
}
