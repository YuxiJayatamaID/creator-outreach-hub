import type { CreatorRecord, Thread, Message } from '../types/outreach'

/**
 * Pure helpers shared by the 3-column workspace (InboxThreeCol) and reused by
 * tests. Kept side-effect free so they can be unit-tested in isolation.
 */

export type InboxCategory = 'needs_reply' | 'follow_up' | 'showcase' | 'samples' | 'paid'

export const CATEGORY_FROM_STATUS: Record<string, InboxCategory> = {
  // The Request Sample pipeline is archived. New inbound emails are no longer
  // bucketed into the hidden 'samples' category; sample-stage signals settle on
  // the neutral 'needs_reply' instead. Historical records are untouched.
  interested: 'needs_reply',
  showcase_updated: 'showcase',
  product_list_sent: 'showcase',
  product_selected: 'needs_reply',
  sample_requested: 'needs_reply',
  sample_approved: 'paid',
  negotiating: 'paid',
  offer_sent: 'paid',
  accepted: 'paid',
  completed: 'paid',
  declined: 'needs_reply',
}

export const FOLLOWUP_AFTER_DAYS = 3

/** Render a template string against a context dict. Mirrors Inbox. */
export function renderTemplate(tpl: string, ctx: Record<string, string>): string {
  let out = tpl.replace(/\{\{(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_m, key, inner) => (ctx[key] ? inner : ''))
  for (const k of Object.keys(ctx)) out = out.split(`{${k}}`).join(ctx[k])
  return out.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '')
}

/** Collapse whitespace and cap a snippet at 120 chars. */
export function snippetOf(body?: string): string {
  const s = (body ?? '').trim().replace(/\s+/g, ' ')
  return s.length > 120 ? `${s.slice(0, 120)}…` : s
}

/** Whole days elapsed since ISO timestamp (0 for missing/invalid). */
export function awaitingDays(iso?: string): number {
  if (!iso) return 0
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return 0
  return Math.max(0, Math.floor((Date.now() - t) / 86_400_000))
}

/**
 * Natural "how long since we last spoke" phrase for templates.
 * - days > 0 → "3 days" (or "1 day")
 * - days == 0 / unknown → "a while" (avoids the vague, misleading "0 days"
 *   that appeared when no reliable timestamp existed).
 */
export function followUpPhrase(iso?: string): string {
  const days = awaitingDays(iso)
  if (days <= 0) return 'a while'
  return days === 1 ? '1 day' : `${days} days`
}

/**
 * Resolve a human-readable campaign name for a thread. Prefer the linked
 * campaign's name when known; otherwise fall back to the thread subject with
 * reply prefixes stripped (the classic Inbox behavior), so a follow-up is never
 * left with an empty {campaign}.
 */
export function campaignFromThread(campaignName?: string, subject?: string | null): string {
  if (campaignName?.trim()) return campaignName.trim()
  const s = (subject || '').replace(/^(re|fw|fwd)\s*:\s*/i, '').trim()
  return s || 'Creator Outreach'
}

/** Sortable timestamp for a message (receivedAt falls back to sentAt). */
export function messageTime(m: Pick<Message, 'receivedAt' | 'sentAt'>): string {
  return m.receivedAt ?? m.sentAt ?? ''
}

/**
 * Stable chronological sort for chat messages — oldest first, so the newest
 * message always renders at the bottom regardless of the order the repository
 * returns them in.
 */
export function sortMessagesOldestFirst(a: Message, b: Message): number {
  return messageTime(a).localeCompare(messageTime(b))
}

/** The newest message in a list, chosen by timestamp regardless of input order. */
export function latestMessageOf(msgs: Message[]): Message | undefined {
  if (msgs.length === 0) return undefined
  let best = msgs[0]
  for (const m of msgs) if (messageTime(m) > messageTime(best)) best = m
  return best
}

/**
 * Category suggested purely from an AI classification status. Returns null when
 * the status maps to the neutral "needs_reply" (i.e. no stronger signal).
 */
export function categoryFromCandidate(proposedStatus?: string): InboxCategory | null {
  const cat = CATEGORY_FROM_STATUS[proposedStatus ?? '']
  return cat && cat !== 'needs_reply' ? cat : null
}

/**
 * Build the canonical visible-creator list for the 3-column Inbox from the ids
 * of creators that own a visible (non-archived) thread. Enriches from the
 * creators-proxy results when available, but ALWAYS emits an entry per owner so
 * conversation history is never hidden just because the proxy returned little or
 * nothing (the regression that made "all history disappear").
 */
export function buildOwnerList(
  threadOwnerIds: Iterable<string>,
  creatorsById: ReadonlyMap<string, CreatorRecord>,
): CreatorRecord[] {
  const seen = new Set<string>()
  const list: CreatorRecord[] = []
  for (const id of threadOwnerIds) {
    if (seen.has(id)) continue
    seen.add(id)
    list.push(creatorsById.get(id) ?? ({ id } as CreatorRecord))
  }
  return list
}

/**
 * Map the latest visible (non-archived) thread to each owner. Owners are real
 * creators (keyed by creatorId) when a thread is matched, otherwise each
 * un-matched thread becomes its own owner keyed by "thread:<id>". Archived
 * threads are always excluded. This is what guarantees conversation history is
 * never hidden just because a thread lacks a creatorId.
 */
export function buildThreadByCreator(threads: Thread[]): Map<string, Thread> {
  const map = new Map<string, Thread>()
  for (const t of threads) {
    if (t.archivedAt) continue
    const key = t.creatorId ?? `thread:${t.id}`
    const prev = map.get(key)
    if (!prev || !prev.lastMessageAt || (t.lastMessageAt && t.lastMessageAt > prev.lastMessageAt)) {
      map.set(key, t)
    }
  }
  return map
}

/**
 * Idle heuristic: an outbound thread idle >= FOLLOWUP_AFTER_DAYS and not already
 * engaged is a follow-up; everything else stays "needs_reply".
 */
export function categoryFromIdle(
  direction: string | undefined,
  receivedAt: string | undefined,
  engaged = false,
): 'follow_up' | 'needs_reply' {
  if (direction !== 'outbound') return 'needs_reply'
  if (!engaged && awaitingDays(receivedAt) >= FOLLOWUP_AFTER_DAYS) return 'follow_up'
  return 'needs_reply'
}
