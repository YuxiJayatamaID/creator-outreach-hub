import { describe, expect, it } from 'vitest'
import { makeReadOnlyService, isReadOnlyService } from './readOnlyService'

// A base service whose WRITE methods would throw if they were ever actually
// reached. The read-only guard must intercept them BEFORE they hit the base.
const base = {
  listThreads: async () => [{ id: 't1' }],
  listMessages: async () => [{ id: 'm1' }],
  createOutboxDraft: async () => {
    throw new Error('REACHED BASE WRITE — BAD')
  },
  setThreadArchived: async () => {
    throw new Error('REACHED BASE WRITE — BAD')
  },
  deleteThread: async () => {
    throw new Error('REACHED BASE WRITE — BAD')
  },
  decideCandidate: async () => {
    throw new Error('REACHED BASE WRITE — BAD')
  },
  recordStatusEvent: async () => {
    throw new Error('REACHED BASE WRITE — BAD')
  },
  setThreadGoal: async () => {
    throw new Error('REACHED BASE WRITE — BAD')
  },
  addCreatorMemory: async () => {
    throw new Error('REACHED BASE WRITE — BAD')
  },
  saveReplyTemplates: async () => {
    throw new Error('REACHED BASE WRITE — BAD')
  },
} as any

describe('makeReadOnlyService (staging guard)', () => {
  it('forwards READS through to the base service', async () => {
    const svc = makeReadOnlyService(base)
    await expect(svc.listThreads()).resolves.toEqual([{ id: 't1' }])
    await expect(svc.listMessages()).resolves.toEqual([{ id: 'm1' }])
  })

  it('blocks WRITES without ever reaching the base', async () => {
    const svc = makeReadOnlyService(base) as any
    const writers = [
      'createOutboxDraft',
      'setThreadArchived',
      'deleteThread',
      'decideCandidate',
      'recordStatusEvent',
      'setThreadGoal',
      'addCreatorMemory',
      'saveReplyTemplates',
    ]
    for (const method of writers) {
      await expect(svc[method]({})).resolves.toBeUndefined()
    }
  })

  it('leaves real reads untouched while writes return undefined', async () => {
    const svc = makeReadOnlyService(base) as any
    const threads = await svc.listThreads()
    expect(threads).toHaveLength(1)
    // After a blocked write, the underlying data is unchanged.
    await svc.createOutboxDraft({})
    const again = await svc.listThreads()
    expect(again).toEqual(threads)
  })

  it('is flagged by isReadOnlyService only when wrapped', () => {
    expect(isReadOnlyService(base)).toBe(false)
    expect(isReadOnlyService(makeReadOnlyService(base))).toBe(true)
  })
})
