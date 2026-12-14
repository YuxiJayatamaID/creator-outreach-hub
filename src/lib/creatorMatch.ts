import type { CreatorRecord, CreatorSuppression, Message, Thread } from '../types/outreach'
import { getOutreachService } from '../services/outreach.service'
import { normalizeEmail } from './email'
import { isSuppressed } from './creatorSuppression'

/**
 * creatorMatch — Phase A: reconnect email ↔ creator (READ-ONLY).
 *
 * Problem: most threads have no `creator_id`, so their inbox rows carry no
 * identity and therefore no perf badge. This module bridges the gap by
 * resolving the **sender email** of an unmatched thread to a creator record via
 * `creators-proxy` (lookup by normalized email). It only READS — it never
 * writes back to `outreach_threads.creator_id`. Writes back are a separate,
 * human-approved step.
 *
 * Results are cached per email so the list + detail share one lookup.
 */

/** Extract the bare email from a raw sender string, e.g. "Name <a@b.com>" → "a@b.com". */
export function extractBareEmail(raw?: string | null): string {
  if (!raw) return ''
  const m = raw.match(/<([^<>]+)>/)
  return normalizeEmail(m ? m[1] : raw)
}

const cache = new Map<string, CreatorRecord | null>()
const inflight = new Map<string, Promise<CreatorRecord | null>>()

// Suppression list cache (one load per session) so sinkron classification can
// refuse to attach identity/perf to hidden or blocked creators without re-querying
// the suppression table for every sender.
let suppressionsCache: CreatorSuppression[] | null = null
let suppressionsInflight: Promise<CreatorSuppression[]> | null = null

function loadSuppressions(): Promise<CreatorSuppression[]> {
  if (suppressionsCache) return Promise.resolve(suppressionsCache)
  if (suppressionsInflight) return suppressionsInflight
  let p: Promise<CreatorSuppression[]>
  try {
    const svc = getOutreachService()
    if (typeof svc.listSuppressions !== 'function') {
      suppressionsCache = []
      return Promise.resolve([])
    }
    p = svc.listSuppressions()
  } catch {
    suppressionsCache = []
    return Promise.resolve([])
  }
  suppressionsInflight = p
    .then((rows) => {
      suppressionsCache = rows
      suppressionsInflight = null
      return rows
    })
    .catch(() => {
      suppressionsInflight = null
      return [] as CreatorSuppression[]
    })
  return suppressionsInflight
}

/** Test-only hook: clear all caches (suppression + email) between tests. */
export function __resetSuppressionsCache(): void {
  suppressionsCache = null
  suppressionsInflight = null
  cache.clear()
  inflight.clear()
}

/** True if a normalized sender email is currently suppressed (deleted or blocked). */
async function isSenderSuppressed(email: string): Promise<boolean> {
  if (!email) return false
  const rows = await loadSuppressions()
  return isSuppressed(rows, { normalizedEmail: email })
}

/** Resolve one sender address to the first matching creator (or null). Read-only. */
export function resolveEmailToCreator(rawEmail?: string | null): Promise<CreatorRecord | null> {
  const email = extractBareEmail(rawEmail)
  if (!email) return Promise.resolve(null)
  const hit = cache.get(email)
  if (hit !== undefined) return Promise.resolve(hit)
  const pending = inflight.get(email)
  if (pending) return pending
  const p = (async () => {
    // Sinkron: never attach identity to a suppressed (hidden/blocked) creator.
    if (await isSenderSuppressed(email)) {
      cache.set(email, null)
      inflight.delete(email)
      return null
    }
    const rows = await getOutreachService().resolveCreators({ email })
    const rec = rows && rows.length > 0 ? rows[0] : null
    cache.set(email, rec)
    inflight.delete(email)
    return rec
  })()
    .catch(() => {
      cache.set(email, null)
      inflight.delete(email)
      return null
    })
  inflight.set(email, p)
  return p
}

/** Latest inbound message of a thread (newest by receivedAt), or undefined. */
function newestInbound(msgs: Message[]): Message | undefined {
  let best: Message | undefined
  for (const m of msgs) {
    if (m.direction !== 'inbound') continue
    if (!best || (m.receivedAt ?? '') > (best.receivedAt ?? '')) best = m
  }
  return best
}

/**
 * For every visible thread without a `creator_id`, resolve its newest inbound
 * sender to a creator record and return a map ownerKey → enriched record
 * (ownerKey = "thread:<id>"). Never touches the database. Reads only.
 */
export async function enrichUnmatchedFromMessages(
  threads: Thread[],
  messagesByThread: ReadonlyMap<string, Message[]>,
): Promise<Map<string, CreatorRecord>> {
  const targets: { ownerKey: string; email: string }[] = []
  for (const t of threads) {
    if (t.creatorId || t.archivedAt) continue
    const msgs = messagesByThread.get(t.id) ?? []
    const email = extractBareEmail(newestInbound(msgs)?.fromAddress)
    if (email) targets.push({ ownerKey: `thread:${t.id}`, email })
  }
  if (targets.length === 0) return new Map()

  const uniqueEmails = [...new Set(targets.map((t) => t.email))]
  const resolved: (CreatorRecord | null)[] = []
  const LIMIT = 12
  for (let i = 0; i < uniqueEmails.length; i += LIMIT) {
    const batch = uniqueEmails.slice(i, i + LIMIT)
    const found = await Promise.all(batch.map((e) => resolveEmailToCreator(e)))
    resolved.push(...found)
  }
  const byEmail = new Map<string, CreatorRecord | null>()
  uniqueEmails.forEach((e, idx) => byEmail.set(e, resolved[idx]))

  const result = new Map<string, CreatorRecord>()
  for (const target of targets) {
    const rec = byEmail.get(target.email)
    if (rec) result.set(target.ownerKey, { ...rec, id: target.ownerKey })
  }
  return result
}
