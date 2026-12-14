import { getSupabaseClient } from './supabase'
import type { UseeCreatorSample } from '../data/useeSample'

/**
 * ThreadBridge — READ-ONLY preview bridge to the production Hub database.
 *
 * Fetches real conversation threads + messages (SELECT only, never writes) and
 * matches them to usee creator cards by the inbound sender's address. This is
 * purely a staging preview: it changes nothing in production. If Supabase env
 * vars are missing or a fetch fails, it safely returns {} (cards just show the
 * fallback placeholder).
 */

export interface ThreadPreview {
  threadId: string
  subject: string
  lastInbound?: { body: string; from: string; at: string }
  previewCount: number
}

function norm(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function snippet(body: string): string {
  const t = body.replace(/\s+/g, ' ').trim()
  return t.length > 140 ? `${t.slice(0, 140)}…` : t
}

export async function fetchThreadPreviews(rows: UseeCreatorSample[]): Promise<Record<string, ThreadPreview>> {
  if (!import.meta.env.VITE_SUPABASE_URL) return {}

  let client: ReturnType<typeof getSupabaseClient>
  try {
    client = getSupabaseClient()
  } catch {
    return {}
  }

  const [tRes, mRes] = await Promise.all([
    client.from('outreach_threads').select('id,subject,archived_at'),
    client
      .from('outreach_messages')
      .select('thread_id,direction,body,from_address,received_at')
      .order('received_at', { ascending: false })
      .limit(600),
  ])

  if (tRes.error || mRes.error) return {}

  const threads = (tRes.data ?? []) as Array<{ id: string; subject: string | null; archived_at: string | null }>
  const msgs = (mRes.data ?? []) as Array<{
    thread_id: string
    direction: string
    body: string | null
    from_address: string | null
    received_at: string | null
  }>

  const perThread = new Map<string, ThreadPreview>()
  for (const t of threads) {
    perThread.set(t.id, { threadId: t.id, subject: t.subject ?? '', previewCount: 0 })
  }
  for (const m of msgs) {
    const tp = perThread.get(m.thread_id)
    if (!tp) continue
    tp.previewCount++
    // First (latest, because ordered desc) inbound with a body becomes the snippet.
    if (m.direction === 'inbound' && m.body && !tp.lastInbound) {
      tp.lastInbound = { body: snippet(m.body), from: m.from_address ?? '', at: m.received_at ?? '' }
    }
  }

  // Match a usee handle to a thread when the inbound sender's local-part either
  // contains the handle or is contained by it (normalized). Best-effort join.
  const byHandle: Record<string, ThreadPreview> = {}
  for (const row of rows) {
    const handle = norm(row.creator)
    if (!handle) continue
    for (const tp of perThread.values()) {
      const ib = tp.lastInbound
      if (ib && ib.from) {
        const local = norm(ib.from.split('@')[0])
        if (local && (local.includes(handle) || handle.includes(local))) {
          byHandle[row.creator] = tp
          break
        }
      }
    }
  }
  return byHandle
}
