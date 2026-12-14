/**
 * bulkTarget — the single rule for whether a thread is a valid bulk-reply
 * target. Previously each Inbox repeated an inline guard that ALSO skipped
 * threads whose latest inbound message had `matchStatus === 'unmatched'`.
 *
 * That was a bug: `matchStatus` is an *import-time* artifact (set when the
 * message first landed, based on whether the sender email exactly matched a
 * creator record then). A real conversation with a resolved address should be
 * sendable even if that auto-match didn't click at import time.
 *
 * The corrected rule: skip only when
 *   1. there is NO resolved email at all, or
 *   2. the rendered draft is empty.
 * We do NOT skip on `matchStatus` alone. Shares one implementation so bulk
 * behavior is identical across the production and classic Inboxes.
 */

export interface BulkThreadLike {
  direction?: string | null
  fromAddress?: string | null
  matchStatus?: string | null
}

/** Resolve the send-to address for a thread from its latest inbound message. */
export function resolveBulkEmail(
  inbound: BulkThreadLike | null | undefined,
  fallbackEmail = '',
): string {
  if (!inbound) return fallbackEmail
  return (inbound.fromAddress ?? '').trim() || fallbackEmail
}

/**
 * Decide whether a resolved target should be skipped.
 *   - no email → skip
 *   - empty draft → skip
 *   - otherwise → send (regardless of `matchStatus`)
 */
export function shouldSkipBulkTarget(
  email: string,
  draft: { subject: string; body: string },
): boolean {
  if (!email.trim()) return true
  if (!draft.subject.trim() || !draft.body.trim()) return true
  return false
}
