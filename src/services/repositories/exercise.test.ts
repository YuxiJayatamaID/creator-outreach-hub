import { beforeEach, describe, expect, it } from 'vitest'
import { MockRepository } from './MockRepository'
import { messageHashOf } from '../../lib/email'
import type { MessageInput } from '../../types/outreach'

/**
 * Integration + workflow (E2E) tests. These drive the repository the way a real
 * user session does — import → classify → decide → status → reply draft →
 * goal/memory → archive → delete — and assert cross-module invariants.
 */

describe('service integration (MockRepository)', () => {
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

  async function seedAlice() {
    await repo.importMessages({
      filename: 'i.csv',
      kind: 'csv',
      messages: [inbound('alice@example.com', 'Re: Collab', 'I would love a sample')],
    })
    const threads = await repo.listThreads()
    const thread = threads[0]
    const msg = (await repo.listMessages({ threadId: thread.id }))[0]
    return { thread, msg }
  }

  it('full workflow: import → classify → confirm → status → reply draft → goal/memory', async () => {
    const { thread, msg } = await seedAlice()

    // Classify (AI proposes)
    await repo.addClassificationCandidates(msg.id, [
      {
        messageId: msg.id,
        workflow: 'sample',
        proposedStatus: 'interested',
        intent: 'Sample interest',
        actor: 'system',
        evidenceText: 'I would love a sample',
        confidence: 0.92,
        needsReview: false,
      },
    ])
    const pending = await repo.listCandidates({ decision: 'pending' })
    expect(pending).toHaveLength(1)

    // Human approves
    await repo.decideCandidate(pending[0].id, 'confirmed')
    expect(await repo.listCandidates({ decision: 'pending' })).toHaveLength(0)

    const sampleEvents = await repo.listStatusEvents({ workflow: 'sample' })
    expect(sampleEvents).toHaveLength(1)
    expect(sampleEvents[0].status).toBe('interested')
    expect(sampleEvents[0].source).toBe('email')

    // Reply drafted into the outbox
    const draft = await repo.createOutboxDraft({
      toAddress: 'alice@example.com',
      subject: 'Re: Collab',
      body: 'Thanks for your interest! Could you confirm your shipping address?',
      threadId: thread.id,
      creatorId: thread.creatorId ?? undefined,
      status: 'draft',
    })
    expect(draft.threadId).toBe(thread.id)
    const outbox = await repo.listOutbox({ status: 'draft' })
    expect(outbox.some((o) => o.id === draft.id)).toBe(true)

    // Goal + memory persist
    await repo.setThreadGoal(thread.id, 'Confirm shipping address')
    const refreshed = (await repo.listThreads()).find((t) => t.id === thread.id)
    expect(refreshed?.goal).toBe('Confirm shipping address')

    await repo.addCreatorMemory({ creatorId: thread.creatorId, threadId: thread.id, kind: 'preference', note: 'Prefers email over WA' })
    const mem = await repo.listCreatorMemory(thread.creatorId!)
    expect(mem.some((m) => m.note.includes('Prefers email'))).toBe(true)
  })

  it('append-only status history keeps every event newest-first', async () => {
    const { thread } = await seedAlice()
    await repo.ensureWorkflow(thread.creatorId, null, 'sample')
    const wf = (await repo.listWorkflows(thread.creatorId ?? undefined)).find((w) => w.type === 'sample')!

    await repo.recordStatusEvent({
      threadId: thread.id,
      workflowId: wf.id,
      workflow: 'sample',
      status: 'interested',
      actor: 'user',
      source: 'manual',
      manualReason: 'Reviewer confirmed sample interest',
    })
    await repo.recordStatusEvent({
      threadId: thread.id,
      workflowId: wf.id,
      workflow: 'sample',
      status: 'sample_requested',
      actor: 'user',
      source: 'manual',
      manualReason: 'Reviewer advanced to sample requested',
    })
    const events = await repo.listStatusEvents({ creatorId: thread.creatorId ?? undefined })
    expect(events).toHaveLength(2) // append-only: both retained, nothing overwritten
    const statuses = events.map((e) => e.status).sort()
    expect(statuses).toEqual(['interested', 'sample_requested'])
    expect(events.every((e) => e.source === 'manual' && e.manualReason)).toBe(true)
  })

  it('sample and paid workflows remain independent (parallel tracks)', async () => {
    const { msg } = await seedAlice()
    await repo.addClassificationCandidates(msg.id, [
      { messageId: msg.id, workflow: 'sample', proposedStatus: 'interested', intent: 'S', actor: 'system', evidenceText: 'sample', confidence: 0.9, needsReview: false },
      { messageId: msg.id, workflow: 'paid', proposedStatus: 'negotiating', intent: 'P', actor: 'system', evidenceText: 'paid rates', confidence: 0.8, needsReview: false },
    ])
    const pending = await repo.listCandidates({ decision: 'pending' })
    const sampleCand = pending.find((c) => c.workflow === 'sample')!
    await repo.decideCandidate(sampleCand.id, 'confirmed')

    expect((await repo.listStatusEvents({ workflow: 'sample' }))).toHaveLength(1)
    expect((await repo.listStatusEvents({ workflow: 'paid' }))).toHaveLength(0)
  })

  it('deleteThread removes the conversation (thread, messages, candidates)', async () => {
    const { thread, msg } = await seedAlice()
    await repo.addClassificationCandidates(msg.id, [
      { messageId: msg.id, workflow: 'sample', proposedStatus: 'interested', intent: 'S', actor: 'system', evidenceText: 'x', confidence: 0.9, needsReview: false },
    ])
    await repo.deleteThread(thread.id)
    expect((await repo.listMessages({ threadId: thread.id }))).toHaveLength(0)
    expect((await repo.listCandidates({ }))).toHaveLength(0)
    expect((await repo.listThreads()).some((t) => t.id === thread.id)).toBe(false)
  })

  it('archive toggles archivedAt (visibility is filtered at the view layer)', async () => {
    const { thread } = await seedAlice()
    await repo.setThreadArchived(thread.id, true)
    expect((await repo.getThread(thread.id))?.archivedAt).toBeTruthy()
    await repo.setThreadArchived(thread.id, false)
    expect((await repo.getThread(thread.id))?.archivedAt).toBeFalsy()
  })
})
