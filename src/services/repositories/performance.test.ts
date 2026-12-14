import { describe, expect, it } from 'vitest'
import { MockRepository } from './MockRepository'
import { messageHashOf } from '../../lib/email'
import type { MessageInput } from '../../types/outreach'

/**
 * Performance / load smoke tests. The thresholds are deliberately generous:
 * this is a sanity guard against accidental O(n^2) regressions, not a
 * micro-benchmark. Running on CI, the absolute numbers vary; we only assert
 * that the same size of work stays comfortably within a sane budget.
 */

describe('service load (MockRepository)', () => {
  it('imports and lists a large batch quickly and deterministically', async () => {
    const repo = new MockRepository(false)
    const N = 1500
    const messages: MessageInput[] = []
    for (let i = 0; i < N; i++) {
      const email = `creator${i % 200}@example.com`
      const subject = i % 2 === 0 ? 'Re: Collab' : 'Re: Paid Campaign'
      const body = `message ${i} about collaboration details`
      messages.push({
        direction: 'inbound',
        fromAddress: email,
        subject,
        body,
        receivedAt: `2026-11-01T${String(i % 24).padStart(2, '0')}:00:00.000Z`,
        sentAt: '2026-11-01T00:00:00.000Z',
        source: 'csv',
        messageHash: messageHashOf(email, subject, body),
      })
    }

    let t0 = performance.now()
    const batch = await repo.importMessages({ filename: 'load.csv', kind: 'csv', messages })
    const importMs = performance.now() - t0
    expect(batch.summary?.inserted).toBe(N)

    t0 = performance.now()
    const threads = await repo.listThreads()
    const listThreadsMs = performance.now() - t0
    expect(threads.length).toBeGreaterThan(0)

    t0 = performance.now()
    const all = await repo.listMessages({})
    const listMessagesMs = performance.now() - t0
    expect(all).toHaveLength(N)

    // Loose budget — catches runaway quadratic behavior without being flaky.
    expect(importMs).toBeLessThan(10_000)
    expect(listThreadsMs).toBeLessThan(2_000)
    expect(listMessagesMs).toBeLessThan(2_000)
  })
})
