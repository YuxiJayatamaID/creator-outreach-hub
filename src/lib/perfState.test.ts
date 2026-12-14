import { describe, expect, it } from 'vitest'
import { derivePerfDisplayState, derivePerfState, PERF_STATE_LABEL } from './perfState'
import type { Message, Thread } from '../types/outreach'

const msg = (dir: 'inbound' | 'outbound', at: string): Message =>
  ({
    id: 'm',
    threadId: 'T',
    creatorId: null,
    campaignId: null,
    direction: dir,
    subject: '',
    body: '',
    sentAt: at,
    receivedAt: at,
    importedAt: '',
    isDuplicate: false,
  }) as Message

const thread = (archivedAt?: string): Thread =>
  ({
    id: 'T',
    creatorId: null,
    campaignId: null,
    subject: '',
    createdAt: '',
    updatedAt: '',
    archivedAt: archivedAt ?? null,
  }) as Thread

describe('derivePerfState', () => {
  it('not_contacted when no messages', () => {
    expect(derivePerfState([]).state).toBe('not_contacted')
  })

  it('awaits_reply when we sent but no inbound', () => {
    const s = derivePerfState([msg('outbound', '2026-11-28T09:00:00Z')])
    expect(s.state).toBe('awaits_reply')
    expect(s.outboundCount).toBe(1)
    expect(s.lastOutboundAt).toBe('2026-11-28T09:00:00Z')
  })

  it('replied when latest activity is inbound', () => {
    const s = derivePerfState([
      msg('outbound', '2026-11-28T09:00:00Z'),
      msg('inbound', '2026-11-29T10:00:00Z'),
    ])
    expect(s.state).toBe('replied')
    expect(s.lastInboundAt).toBe('2026-11-29T10:00:00Z')
    expect(s.totalMessages).toBe(2)
  })

  it('uses newest timestamps across messages', () => {
    const s = derivePerfState([
      msg('outbound', '2026-11-28T09:00:00Z'),
      msg('outbound', '2026-11-30T08:00:00Z'),
    ])
    expect(s.lastOutboundAt).toBe('2026-11-30T08:00:00Z')
    expect(s.state).toBe('awaits_reply')
  })

  it('labels cover all states (English)', () => {
    expect(PERF_STATE_LABEL.not_contacted).toBe('Not contacted')
    expect(PERF_STATE_LABEL.replied).toBe('Replied')
    expect(PERF_STATE_LABEL.archived).toBe('Archived')
  })
})

describe('derivePerfDisplayState', () => {
  it('non-archived thread keeps contact state', () => {
    const info = derivePerfState([msg('inbound', '2026-11-29T10:00:00Z')])
    const d = derivePerfDisplayState(info, thread())
    expect(d.state).toBe('replied')
    expect(d.archived).toBe(false)
    expect(d.reactivated).toBe(false)
  })

  it('archived thread without post-archive reply → archived', () => {
    const info = derivePerfState([msg('inbound', '2026-11-20T10:00:00Z')])
    const d = derivePerfDisplayState(info, thread('2026-11-25T00:00:00Z'))
    expect(d.state).toBe('archived')
    expect(d.archived).toBe(true)
    expect(d.reactivated).toBe(false)
  })

  it('archived thread WITH post-archive reply → reactivated (replied)', () => {
    const info = derivePerfState([msg('inbound', '2026-11-29T10:00:00Z')])
    const d = derivePerfDisplayState(info, thread('2026-11-25T00:00:00Z'))
    expect(d.state).toBe('replied')
    expect(d.archived).toBe(true)
    expect(d.reactivated).toBe(true)
  })
})
