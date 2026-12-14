import type { Message, Thread } from '../types/outreach'

/**
 * perfState — M1+M2: derive a per-creator contact state + timeline summary.
 *
 * Pure functions over message/thread facts. This is what turns the "Performa"
 * tab from a static scoreboard into a kanban with actionable states:
 *
 *   not_contacted → we have never engaged (no thread / no outbound)
 *   sent          → we sent something, but we have no reply evidence yet
 *   awaits_reply  → last outbound, no inbound since → waiting on them
 *   replied       → latest activity is inbound → they replied back
 *
 * Nothing here writes; it only classifies what already exists.
 */

export type PerfContactState = 'not_contacted' | 'sent' | 'awaits_reply' | 'replied' | 'archived'

export interface PerfStateInfo {
  state: PerfContactState
  /** Newest outbound (to creator) timestamp, if any. */
  lastOutboundAt?: string
  /** Newest inbound (from creator) timestamp, if any. */
  lastInboundAt?: string
  totalMessages: number
  inboundCount: number
  outboundCount: number
  /** True when the matched thread is archived. */
  archived?: boolean
  /** True when the creator replied after we archived the thread (reactivated). */
  reactivated?: boolean
}

const newer = (a: string | undefined, b: string | undefined): string | undefined => {
  if (!a) return b
  if (!b) return a
  return a > b ? a : b
}

/** Derive contact state + timeline summary from a creator's messages. */
export function derivePerfState(msgs: Message[]): PerfStateInfo {
  let lastOutboundAt: string | undefined
  let lastInboundAt: string | undefined
  let inboundCount = 0
  let outboundCount = 0

  for (const m of msgs) {
    const at = m.receivedAt || m.sentAt || ''
    if (m.direction === 'inbound') {
      inboundCount++
      lastInboundAt = newer(lastInboundAt, at)
    } else {
      outboundCount++
      lastOutboundAt = newer(lastOutboundAt, at)
    }
  }

  let state: PerfContactState = 'not_contacted'
  if (lastInboundAt) {
    state = 'replied'
  } else if (lastOutboundAt) {
    state = outboundCount > 0 && !lastInboundAt ? 'awaits_reply' : 'sent'
  }

  return {
    state,
    lastOutboundAt,
    lastInboundAt,
    totalMessages: inboundCount + outboundCount,
    inboundCount,
    outboundCount,
  }
}

/**
 * M3/M4 closed loop: given the contact state + the matched thread, compute the
 * final display state, honoring archive and reactivation.
 *
 * - If the thread is archived and the creator replied AFTER archiving → the
 *   creator "came back": we re-surface them as replied (reactivated).
 * - If archived with no post-archive reply → show as archived (done/hidden).
 * - Otherwise use the contact state as-is.
 */
export function derivePerfDisplayState(
  info: PerfStateInfo,
  thread?: Thread | null,
): { state: PerfContactState; archived: boolean; reactivated: boolean } {
  const archived = !!thread?.archivedAt
  if (!archived) {
    return { state: info.state, archived: false, reactivated: false }
  }
  const archivedAt = thread.archivedAt ?? ''
  const reactivated = !!(info.lastInboundAt && info.lastInboundAt > archivedAt)
  return {
    state: reactivated ? 'replied' : 'archived',
    archived: true,
    reactivated,
  }
}

export const PERF_STATE_LABEL: Record<PerfContactState, string> = {
  not_contacted: 'Not contacted',
  sent: 'Sent',
  awaits_reply: 'Awaiting reply',
  replied: 'Replied',
  archived: 'Archived',
}

export const PERF_STATE_PILL: Record<PerfContactState, string> = {
  not_contacted: 'bg-gray-100 text-gray-500 border-gray-200',
  sent: 'bg-sky-50 text-sky-700 border-sky-200',
  awaits_reply: 'bg-amber-50 text-amber-700 border-amber-200',
  replied: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  archived: 'bg-gray-50 text-gray-400 border-gray-200',
}

export const PERF_STATE_DOT: Record<PerfContactState, string> = {
  not_contacted: 'bg-gray-300',
  sent: 'bg-sky-400',
  awaits_reply: 'bg-amber-400',
  replied: 'bg-emerald-500',
  archived: 'bg-gray-300',
}
