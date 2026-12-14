/**
 * filterLogic — SINGLE source of truth for how a conversation is bucketed into
 * an Inbox filter category (needs reply / follow-up / showcase / paid).
 *
 * This is the canonical decision used by BOTH the Inbox list (left column) and
 * the chat pane (which drives the AI reply scenario), so a thread shows the
 * same category everywhere and the AI reply is always consistent with the
 * filter it sits in.
 *
 * The precedence chain encodes the intent-classification rules from
 * `knowledge/classifier/04_CLASSIFICATION_RULES.md` and the workflow state
 * model from `knowledge/workflow/02_CREATOR_WORKFLOW.md`:
 *
 *   1. Server-authoritative cadence (due follow-up)  → follow_up
 *   2. Protected senders (always held back)          → follow_up
 *   3. Manual category (owner override)              → used as-is (deal → paid)
 *   4. AI intent classification (proposedStatus)     → showcase/paid/... (unless needs_reply)
 *   5. Fallback by last message: inbound → needs_reply;
 *      outbound + idle ≥ followupAfterDays → follow_up, else needs_reply
 *
 * Pure, side-effect free — unit-testable in isolation.
 */

import { awaitingDays, FOLLOWUP_AFTER_DAYS, type InboxCategory } from './outreachHelpers'

/** Match the visible owner identity and thread, even when the full catalog is loaded. */
export function matchesInboxSearch(query: string, fields: readonly (string | null | undefined)[]): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const text = fields.filter(Boolean).join(' ').toLowerCase()
  return terms.every((term) => text.includes(term))
}

export interface CategoryDecisionInput {
  /** Server-authoritative "this follow-up is due now" flag. */
  dueFollowup: boolean
  /** True when the newest inbound sender is a protected (held-back) sender. */
  protected_: boolean
  /** Owner-set manual category (may be 'deal' or one of the InboxCategory). */
  manualCategory?: string | null
  /**
   * Category derived from the AI intent classification (already mapped through
   * CATEGORY_FROM_STATUS). Pass null/undefined when no classification exists or
   * it resolved to needs_reply.
   */
  candidateCategory?: InboxCategory | null
  /** Direction of the newest message in the thread. */
  latestDirection?: string | null
  /** receivedAt of the newest message (for the idle-days rule). */
  latestReceivedAt?: string | null
  /** sentAt of the newest message (fallback when receivedAt is missing). */
  latestSentAt?: string | null
  /** Idle days that trigger "follow-up" (default 3). */
  followupAfterDays?: number
}

/** Decide the Inbox filter category for a conversation. Never returns null. */
export function decideCategory(input: CategoryDecisionInput): InboxCategory {
  if (input.dueFollowup || input.protected_) return 'follow_up'

  const mc = input.manualCategory
  if (mc) {
    if (mc === 'deal') return 'paid'
    if (
      mc === 'needs_reply' ||
      mc === 'follow_up' ||
      mc === 'showcase' ||
      mc === 'samples' ||
      mc === 'paid'
    ) {
      return mc
    }
  }

  if (input.candidateCategory && input.candidateCategory !== 'needs_reply') {
    return input.candidateCategory
  }

  const dir = input.latestDirection
  if (!dir) return 'needs_reply'
  if (dir !== 'outbound') return 'needs_reply'

  const after = input.followupAfterDays ?? FOLLOWUP_AFTER_DAYS
  const idle = awaitingDays(input.latestReceivedAt ?? input.latestSentAt ?? '')
  return idle >= after ? 'follow_up' : 'needs_reply'
}
