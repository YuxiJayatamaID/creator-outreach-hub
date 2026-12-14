import { getSupabaseClient } from './supabase'

/**
 * EmailBridge — READ-ONLY bridge to the production email/conversation world.
 *
 * Uses the same server-side RPC the production Inbox uses (get_inbox_view,
 * security definer) to read real thread categories, then maps creator_id ->
 * TikTok handle via the read-only creators-proxy. This gives each usee creator
 * a second signal: the email/conversation state (needs_reply / showcase /
 * samples / paid / follow_up). Nothing is ever written.
 */

export type EmailCategory = 'needs_reply' | 'follow_up' | 'showcase' | 'samples' | 'paid'

export interface EmailSignal {
  category: EmailCategory | 'none'
  subject?: string
  lastDirection?: string
  lastAt?: string
}

const CAT_ORDER: Record<string, number> = {
  needs_reply: 1,
  paid: 2,
  samples: 3,
  showcase: 4,
  follow_up: 5,
  none: 9,
}

export function emailPriority(sig: EmailSignal): number {
  return CAT_ORDER[sig?.category ?? 'none'] ?? 9
}

/** Tally counts per category (for the filter pills). */
export function emailCounts(signals: Record<string, EmailSignal>): Record<string, number> {
  const c: Record<string, number> = { all: 0, needs_reply: 0, follow_up: 0, showcase: 0, samples: 0, paid: 0, none: 0 }
  for (const s of Object.values(signals)) {
    c.all++
    c[s.category] = (c[s.category] ?? 0) + 1
  }
  return c
}

/** Best-effort mapping of creator_id -> TikTok handle via creators-proxy. */
async function creatorIdToHandle(ids: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  if (ids.length === 0) return map
  try {
    const client = getSupabaseClient()
    // Fetch the whole (small) master list once; build id -> handle locally.
    const { data, error } = await client.functions.invoke('creators-proxy', {
      body: { limit: 2000 },
    })
    if (error || !data?.ok) return map
    const creators = (data.creators ?? []) as Array<{
      id: string
      normalizedTiktok?: string | null
      tiktokLink?: string | null
    }>
    for (const c of creators) {
      const id = Number(c.id)
      if (!Number.isFinite(id)) continue
      const handle = (c.normalizedTiktok ?? c.tiktokLink ?? '').replace(/^https?:\/\/tiktok\.com\//i, '').replace(/^@/, '').toLowerCase()
      if (handle) map.set(id, handle)
    }
  } catch {
    /* keep empty map */
  }
  return map
}

export interface EmailThread {
  id: number
  category: EmailCategory
  subject: string
  lastMessageAt: string | null
  lastDirection: string
  archived: boolean
  ownerKey: string
}

/**
 * fetchEmailThreadList — READ-ONLY: the raw email thread list from the same
 * server-side RPC the production Inbox uses. Used by layout B ("Email butuh
 * aksi") so Alex can see the real conversation queue independently of whether
 * it overlaps with usee performance data. Never writes.
 */
export async function fetchEmailThreadList(): Promise<EmailThread[]> {
  let client
  try {
    client = getSupabaseClient()
  } catch {
    return []
  }
  try {
    const { data, error } = await client.rpc('get_inbox_view')
    if (error || !Array.isArray(data)) return []
    const out: EmailThread[] = []
    for (const r of data as Array<Record<string, unknown>>) {
      const cat = (r.category as EmailCategory) || 'needs_reply'
      if (!CAT_ORDER[cat]) continue
      out.push({
        id: Number(r.thread_id ?? r.id),
        category: cat,
        subject: typeof r.subject === 'string' ? r.subject : '',
        lastMessageAt: typeof r.last_message_at === 'string' ? r.last_message_at : null,
        lastDirection: typeof r.last_direction === 'string' ? r.last_direction : 'inbound',
        archived: Boolean(r.archived),
        ownerKey: typeof r.owner_key === 'string' ? r.owner_key : '',
      })
    }
    return out
  } catch {
    return []
  }
}

export async function fetchEmailSignals(handles: string[]): Promise<Record<string, EmailSignal>> {
  const out: Record<string, EmailSignal> = {}
  const handleSet = new Set(handles.map((h) => h.toLowerCase()))

  let client
  try {
    client = getSupabaseClient()
  } catch {
    return out
  }

  // 1. Read real thread categories from the server-side inbox RPC.
  const { data, error } = await client.rpc('get_inbox_view')
  if (error || !Array.isArray(data)) return out

  const withCreator = (data as Array<Record<string, unknown>>).filter((r) => r.creator_id != null)
  const creatorIds = [...new Set(withCreator.map((r) => Number(r.creator_id)))]
  const idToHandle = await creatorIdToHandle(creatorIds)

  // 2. Match threads to usee handles via creator_id -> handle.
  for (const r of withCreator) {
    const handle = idToHandle.get(Number(r.creator_id))
    if (!handle || !handleSet.has(handle)) continue
    const existing = out[handle]
    const cat = (r.category as EmailCategory) || 'needs_reply'
    // Keep the highest-priority category for this creator.
    if (!existing || CAT_ORDER[cat] < CAT_ORDER[existing.category]) {
      out[handle] = {
        category: cat,
        subject: typeof r.subject === 'string' ? r.subject : undefined,
        lastDirection: typeof r.last_direction === 'string' ? r.last_direction : undefined,
        lastAt: typeof r.last_at === 'string' ? r.last_at : undefined,
      }
    }
  }
  return out
}
