import type { CreatorRecord, Message } from '../types/outreach'
import { getOutreachService } from '../services/outreach.service'
import { extractBareEmail } from './creatorMatch'

/**
 * perfBridge — Phase A for the Performa tab: link a performer handle to an
 * existing inbox thread (READ-ONLY).
 *
 * The classic email→creator direction (creatorMatch) enriches *threads* with a
 * creator. Here we go the opposite way, which is what makes a *performer*
 * actionable: given a usee handle, resolve it to a creator via the
 * `creators-proxy` search (covers normalized_tiktok), read the creator's email,
 * then find an inbox thread whose newest inbound sender matches that email.
 *
 * If a thread exists, the performer can "Open thread & reply". If not, we still
 * have the creator's email so "Send first email" can target a real address.
 *
 * Everything is read-only; nothing is written. Results are cached per handle.
 */

export interface PerfBridgeLink {
  email: string
  creator: CreatorRecord
  /** Matched thread owner key ("c:<id>" or "thread:<id>"), if any. */
  ownerId?: string
  threadId?: string
}

const cache = new Map<string, PerfBridgeLink | null>()
const inflight = new Map<string, Promise<PerfBridgeLink | null>>()

/** Test/session helper: clear cached lookups. */
export function resetPerfBridgeCache() {
  cache.clear()
  inflight.clear()
}

/** Resolve a performer handle → creator record (via proxy search by tiktok). */
async function resolveCreatorByHandle(handle: string): Promise<CreatorRecord | null> {
  const rows = await getOutreachService().resolveCreators({ search: handle })
  if (!rows || rows.length === 0) return null
  const exact = rows.find((r) => r.normalizedTiktok?.toLowerCase() === handle)
  return exact ?? rows[0] ?? null
}

/** Build email → thread owner key from all messages (newest inbound sender). */
function buildEmailToThread(messages: Message[]): Map<string, { threadId: string; ownerId: string }> {
  const map = new Map<string, { threadId: string; ownerId: string }>()
  // Track newest inbound per thread to pick the most recent for each sender.
  const newestByThread = new Map<string, string>()
  for (const m of messages) {
    if (m.direction !== 'inbound' || !m.threadId) continue
    const at = m.receivedAt ?? m.sentAt ?? ''
    const prev = newestByThread.get(m.threadId)
    if (!prev || at > prev) newestByThread.set(m.threadId, at)
  }
  const byThread = new Map<string, string>()
  for (const m of messages) {
    if (m.direction !== 'inbound' || !m.threadId) continue
    const email = extractBareEmail(m.fromAddress)
    if (!email) continue
    const existing = byThread.get(email)
    if (!existing || (newestByThread.get(m.threadId) ?? '') > (newestByThread.get(existing) ?? '')) {
      byThread.set(email, m.threadId)
    }
  }
  for (const [email, threadId] of byThread) {
    map.set(email, { threadId, ownerId: `thread:${threadId}` })
  }
  return map
}

/**
 * Resolve a single performer handle to a bridge link. `messages` is the full
 * message list used to find a matching thread by sender email. Read-only.
 */
export function resolvePerfHandle(
  handle: string,
  messages: Message[],
): Promise<PerfBridgeLink | null> {
  const key = handle.toLowerCase()
  const hit = cache.get(key)
  if (hit !== undefined) return Promise.resolve(hit)
  const pending = inflight.get(key)
  if (pending) return pending

  const emailToThread = buildEmailToThread(messages)
  const p = (async () => {
    try {
      const creator = await resolveCreatorByHandle(key)
      if (!creator) {
        cache.set(key, null)
        return null
      }
      const email = creator.email ?? ''
      const match = email ? emailToThread.get(extractBareEmail(email)) : undefined
      const link: PerfBridgeLink = {
        email,
        creator,
        ownerId: match?.ownerId,
        threadId: match?.threadId,
      }
      cache.set(key, link)
      return link
    } catch {
      cache.set(key, null)
      return null
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, p)
  return p
}

/**
 * Resolve many handles in bounded parallel batches. Returns a map handle → link.
 */
export async function resolvePerfHandles(
  handles: string[],
  messages: Message[],
  batchSize = 10,
): Promise<Map<string, PerfBridgeLink>> {
  const result = new Map<string, PerfBridgeLink>()
  const unique = [...new Set(handles.map((h) => h.toLowerCase()))]
  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize)
    const links = await Promise.all(batch.map((h) => resolvePerfHandle(h, messages)))
    batch.forEach((h, idx) => {
      const link = links[idx]
      if (link) result.set(h, link)
    })
  }
  return result
}
