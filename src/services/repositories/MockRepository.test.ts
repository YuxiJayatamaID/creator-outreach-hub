import { beforeEach, describe, expect, it } from 'vitest'
import { MockRepository } from './MockRepository'
import { messageHashOf } from '../../lib/email'
import type { ClassificationDraft, MessageInput } from '../../types/outreach'

describe('MockRepository', () => {
  let repo: MockRepository

  beforeEach(() => {
    repo = new MockRepository(false)
  })

  function inbound(email: string, subject: string, body: string, overrides: Partial<MessageInput> = {}): MessageInput {
    const receivedAt = overrides.receivedAt ?? '2026-10-02T09:00:00.000Z'
    return {
      direction: 'inbound',
      fromAddress: email,
      subject,
      body,
      receivedAt,
      sentAt: receivedAt,
      source: 'csv',
      messageHash: messageHashOf(email, subject, body),
      ...overrides,
    }
  }

  it('imports messages and groups them into threads by creator + subject', async () => {
    const batch = await repo.importMessages({
      filename: 't.csv',
      kind: 'csv',
      messages: [
        inbound('alice@example.com', 'Re: Collab', 'first', { receivedAt: '2026-10-02T09:00:00.000Z' }),
        inbound('alice@example.com', 'Re: Collab', 'second', { receivedAt: '2026-10-02T10:00:00.000Z' }),
      ],
    })
    expect(batch.summary?.inserted).toBe(2)
    const msgs = await repo.listMessages({})
    const threadIds = new Set(msgs.map((m) => m.threadId))
    expect(threadIds.size).toBe(1)
  })

  it('skips duplicate message content on import', async () => {
    const m = inbound('alice@example.com', 'Re: Collab', 'same body')
    const batch = await repo.importMessages({ filename: 't.csv', kind: 'csv', messages: [m, { ...m }] })
    expect(batch.summary?.inserted).toBe(1)
    expect(batch.summary?.duplicatesSkipped).toBe(1)
  })

  it('creates classification candidates and an explicit decision records a status event', async () => {
    await repo.importMessages({
      filename: 'c.csv',
      kind: 'csv',
      messages: [inbound('alice@example.com', 'Collab', 'I am interested in a sample')],
    })
    const msg = (await repo.listMessages({}))[0]
    const draft: ClassificationDraft = {
      messageId: msg.id,
      workflow: 'sample',
      proposedStatus: 'interested',
      intent: 'Sample interest',
      actor: 'system',
      evidenceText: 'I am interested in a sample',
      confidence: 0.9,
      needsReview: false,
    }
    await repo.addClassificationCandidates(msg.id, [draft])

    const pending = await repo.listCandidates({ decision: 'pending' })
    expect(pending).toHaveLength(1)

    await repo.decideCandidate(pending[0].id, 'confirmed')

    const events = await repo.listStatusEvents({ workflow: 'sample' })
    expect(events).toHaveLength(1)
    expect(events[0].status).toBe('interested')
    expect(events[0].workflow).toBe('sample')
  })

  it('keeps Sample and Paid workflows independent', async () => {
    await repo.importMessages({
      filename: 'c.csv',
      kind: 'csv',
      messages: [inbound('alice@example.com', 'Collab', 'I want a sample and can negotiate paid rates')],
    })
    const msg = (await repo.listMessages({}))[0]
    const drafts: ClassificationDraft[] = [
      { messageId: msg.id, workflow: 'sample', proposedStatus: 'interested', intent: 'Sample', actor: 'system', evidenceText: 'sample', confidence: 0.9, needsReview: false },
      { messageId: msg.id, workflow: 'paid', proposedStatus: 'negotiating', intent: 'Paid', actor: 'system', evidenceText: 'paid rates', confidence: 0.8, needsReview: false },
    ]
    await repo.addClassificationCandidates(msg.id, drafts)
    const pending = await repo.listCandidates({ decision: 'pending' })
    expect(pending).toHaveLength(2)

    const sampleCand = pending.find((c) => c.workflow === 'sample')!
    await repo.decideCandidate(sampleCand.id, 'confirmed')

    const sampleEvents = await repo.listStatusEvents({ workflow: 'sample' })
    const paidEvents = await repo.listStatusEvents({ workflow: 'paid' })
    expect(sampleEvents).toHaveLength(1)
    expect(paidEvents).toHaveLength(0)
    expect(sampleEvents[0].status).toBe('interested')
  })

  it('exposes due follow-up thread ids consistent with dashboard metrics', async () => {
    const [metrics, dueIds] = await Promise.all([repo.getDashboardMetrics(), repo.listFollowupDueThreadIds()])
    // One id per due thread, no duplicates, all strings, and the count matches
    // the dashboard card's follow-ups total (same cadence rule).
    expect(Array.isArray(dueIds)).toBe(true)
    expect(new Set(dueIds).size).toBe(dueIds.length)
    expect(dueIds.every((id) => typeof id === 'string')).toBe(true)
    expect(dueIds.length).toBe(metrics.followups)
  })

  it('follow-up due surfaces only never-blasted creators (stage 1)', async () => {
    const daysAgo = (n: number, h = 9) =>
      new Date(Date.now() - n * 86_400_000 - h * 3_600_000).toISOString()

    const outbound = (email: string, subject: string, body: string, sentAt: string): MessageInput => ({
      direction: 'outbound',
      fromAddress: 'alex@usee.media',
      toAddress: email,
      subject,
      body,
      sentAt,
      receivedAt: sentAt,
      source: 'csv',
      messageHash: messageHashOf('alex@usee.media', subject, body),
    })

    // Thread A — never-blasted, first follow-up pending (1 outbound, 5 days ago) → DUE
    // Thread B — already blasted (2 outbounds, first 11 days ago) → must be EXCLUDED
    // Thread C — never-blasted but too early (1 outbound, 1 day ago) → must be EXCLUDED
    await repo.importMessages({
      filename: 'f.csv',
      kind: 'csv',
      messages: [
        inbound('alice@example.com', 'Collab A', 'hello', { receivedAt: daysAgo(6) }),
        outbound('alice@example.com', 'Collab A', 'reply one', daysAgo(5)),
        inbound('bob@example.com', 'Collab B', 'hello', { receivedAt: daysAgo(12) }),
        outbound('bob@example.com', 'Collab B', 'reply one', daysAgo(11)),
        outbound('bob@example.com', 'Collab B', 'follow-up two', daysAgo(8)),
        inbound('cara@example.com', 'Collab C', 'hello', { receivedAt: daysAgo(2) }),
        outbound('cara@example.com', 'Collab C', 'reply one', daysAgo(1)),
      ],
    })

    const [metrics, dueIds] = await Promise.all([repo.getDashboardMetrics(), repo.listFollowupDueThreadIds()])

    expect(dueIds.length).toBe(1)
    expect(metrics.followups).toBe(1)
    expect(metrics.followUpStages).toEqual({ 1: 1, 2: 0, 3: 0, 4: 0 })

    // The single due thread is Alice's (never-blasted).
    const threads = await repo.listThreads()
    const alice = threads.find((t) => t.subject === 'Collab A')!
    expect(dueIds[0]).toBe(alice.id)
  })

  it('counts unique contacted respondents, not inbound message volume, in reply rate', async () => {
    for (const creatorId of ['alice', 'bob', 'cara']) {
      await repo.addMessage(inbound(`${creatorId}@example.com`, 'Outreach', 'Hello', { creatorId, direction: 'outbound', toAddress: `${creatorId}@example.com` }))
    }
    for (const [creatorId, body] of [['alice', 'Reply one'], ['alice', 'Reply two'], ['unsolicited', 'Unsolicited inbound']]) {
      await repo.addMessage(inbound(`${creatorId}@example.com`, 'Outreach', body, { creatorId }))
    }
    const { summary } = await repo.getAnalytics()
    expect(summary.uniqueCreatorsContacted).toBe(3)
    expect(summary.replies).toBe(3)
    expect(summary.replyRate).toBe(33.3)
    expect(summary.conversionRates.replyRate).toBe(33.3)
  })

  it('does not treat unknown creator ids or unsolicited mail as contacted creators', async () => {
    await repo.addMessage(inbound('unknown@example.com', 'Unknown', 'Hello', { direction: 'outbound' }))
    await repo.addMessage(inbound('unknown@example.com', 'Unknown', 'Hi'))
    const { summary } = await repo.getAnalytics()
    expect(summary.uniqueCreatorsContacted).toBe(0)
    expect(summary.replies).toBe(1)
    expect(summary.replyRate).toBe(0)
  })

  it('rejecting a candidate records no status event', async () => {
    await repo.importMessages({
      filename: 'c.csv',
      kind: 'csv',
      messages: [inbound('alice@example.com', 'Collab', 'maybe?')],
    })
    const msg = (await repo.listMessages({}))[0]
    await repo.addClassificationCandidates(msg.id, [
      { messageId: msg.id, workflow: 'sample', proposedStatus: 'interested', intent: 'Sample', actor: 'system', evidenceText: 'maybe', confidence: 0.6, needsReview: false },
    ])
    const pending = await repo.listCandidates({ decision: 'pending' })
    await repo.decideCandidate(pending[0].id, 'rejected')
    expect(await repo.listStatusEvents({ workflow: 'sample' })).toHaveLength(0)
  })
})
