import { describe, expect, it } from 'vitest'
import { MockRepository } from '../services/repositories/MockRepository'
import { messageHashOf } from './email'
import {
  CATEGORY_FROM_STATUS,
  FOLLOWUP_AFTER_DAYS,
  categoryFromCandidate,
  renderTemplate,
  snippetOf,
} from './outreachHelpers'
import type { MessageInput } from '../types/outreach'

/**
 * Smoke tests — fast, basic checks that the core building blocks the user
 * interacts with (helpers + repository) still respond correctly after any
 * build. These are intentionally shallow; they catch "is the module broken"
 * rather than full behavior.
 */

describe('smoke', () => {
  it('helpers module loads and exposes its contract', () => {
    expect(typeof renderTemplate).toBe('function')
    expect(typeof snippetOf).toBe('function')
    expect(typeof categoryFromCandidate).toBe('function')
    expect(FOLLOWUP_AFTER_DAYS).toBe(3)
    expect(CATEGORY_FROM_STATUS.interested).toBe('needs_reply')
  })

  it('mock repository answers the core queries with sane shapes', async () => {
    const repo = new MockRepository(false)
    const msg: MessageInput = {
      direction: 'inbound',
      fromAddress: 'a@example.com',
      subject: 'Re: Hello',
      body: 'Hi',
      receivedAt: '2026-11-01T00:00:00.000Z',
      sentAt: '2026-11-01T00:00:00.000Z',
      source: 'csv',
      messageHash: messageHashOf('a@example.com', 'Re: Hello', 'Hi'),
    }
    await repo.importMessages({ filename: 's.csv', kind: 'csv', messages: [msg] })

    const threads = await repo.listThreads()
    expect(threads.length).toBe(1)
    expect(typeof threads[0].id).toBe('string')

    const msgs = await repo.listMessages({})
    expect(msgs.length).toBe(1)
    expect(msgs[0].body).toBe('Hi')

    const outbox = await repo.listOutbox({})
    expect(Array.isArray(outbox)).toBe(true)
    expect(outbox.length).toBe(0)

    const campaigns = await repo.listCampaigns()
    expect(Array.isArray(campaigns)).toBe(true)
  })
})
