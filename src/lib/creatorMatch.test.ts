import { afterEach, describe, expect, it } from 'vitest'
import { extractBareEmail, enrichUnmatchedFromMessages, resolveEmailToCreator, __resetSuppressionsCache } from './creatorMatch'
import { resetOutreachService, setOutreachService } from '../services/outreach.service'
import type { CreatorRecord, Message, Thread } from '../types/outreach'

const creator = (email: string, tiktok?: string): CreatorRecord => ({
  id: 'C1',
  email,
  normalizedEmail: email.toLowerCase(),
  normalizedTiktok: tiktok,
  followers: 1000,
})

let calls = 0
const fakeService = {
  resolveCreators: async (q: { email?: string; search?: string }) => {
    calls++
    if (q.email === 'alice@example.com') return [creator('alice@example.com', 'alice_tiktok')]
    return []
  },
} as any

afterEach(() => {
  resetOutreachService()
  __resetSuppressionsCache()
  calls = 0
})

describe('extractBareEmail', () => {
  it('strips display name and lowercases', () => {
    expect(extractBareEmail('Alice <Alice@Example.COM>')).toBe('alice@example.com')
    expect(extractBareEmail('  alice@example.com ')).toBe('alice@example.com')
    expect(extractBareEmail(undefined)).toBe('')
    expect(extractBareEmail(null)).toBe('')
  })
})

describe('resolveEmailToCreator', () => {
  it('resolves and caches (single proxy call)', async () => {
    setOutreachService(fakeService)
    const a = await resolveEmailToCreator('Alice <alice@example.com>')
    const b = await resolveEmailToCreator('alice@example.com')
    expect(a?.normalizedTiktok).toBe('alice_tiktok')
    expect(b).toEqual(a)
    expect(calls).toBe(1)
  })

  it('returns null for unknown email without throwing', async () => {
    setOutreachService(fakeService)
    const r = await resolveEmailToCreator('nobody@example.com')
    expect(r).toBeNull()
  })
})

describe('resolveEmailToCreator (suppression sinkron)', () => {
  it('returns null for a suppressed email (deleted)', async () => {
    const svc = {
      ...fakeService,
      listSuppressions: async () => [
        {
          id: 's1',
          mode: 'deleted',
          normalizedEmail: 'alice@example.com',
          createdAt: '2026-12-01T00:00:00.000Z',
          restoredAt: null,
        },
      ],
    } as any
    setOutreachService(svc)
    const r = await resolveEmailToCreator('Alice <alice@example.com>')
    expect(r).toBeNull()
    expect(calls).toBe(0) // proxy never hit for a suppressed sender
  })

  it('still resolves a non-suppressed email', async () => {
    const svc = {
      ...fakeService,
      listSuppressions: async () => [
        {
          id: 's2',
          mode: 'blocked',
          normalizedEmail: 'spam@example.com',
          createdAt: '2026-12-01T00:00:00.000Z',
          restoredAt: null,
        },
      ],
    } as any
    setOutreachService(svc)
    const a = await resolveEmailToCreator('alice@example.com')
    expect(a?.normalizedTiktok).toBe('alice_tiktok')
  })
})

describe('enrichUnmatchedFromMessages', () => {
  const msg = (dir: 'inbound' | 'outbound', from: string): Message =>
    ({
      id: 'm',
      threadId: 'T',
      creatorId: null,
      campaignId: null,
      direction: dir,
      fromAddress: from,
      subject: '',
      body: '',
      sentAt: '',
      receivedAt: '',
      importedAt: '',
      isDuplicate: false,
    }) as Message

  it('maps unmatched thread sender → enriched creator, skips matched/archived', async () => {
    setOutreachService(fakeService)
    const threads: Thread[] = [
      { id: 'T1', creatorId: null, campaignId: null, subject: '', createdAt: '', updatedAt: '' },
      // already matched — should be skipped
      { id: 'T2', creatorId: 'C9', campaignId: null, subject: '', createdAt: '', updatedAt: '' },
      // archived — should be skipped
      { id: 'T3', creatorId: null, campaignId: null, subject: '', createdAt: '', updatedAt: '', archivedAt: 'x' },
    ] as Thread[]

    const byThread = new Map<string, Message[]>()
    byThread.set('T1', [msg('inbound', 'Alice <alice@example.com>')])
    byThread.set('T3', [msg('inbound', 'alice@example.com')])

    const result = await enrichUnmatchedFromMessages(threads, byThread)
    expect(result.size).toBe(1)
    const rec = result.get('thread:T1')
    expect(rec?.normalizedTiktok).toBe('alice_tiktok')
    expect(rec?.id).toBe('thread:T1')
    expect(result.has('thread:T3')).toBe(false)
  })

  it('returns empty when nothing matches', async () => {
    setOutreachService(fakeService)
    const threads: Thread[] = [
      { id: 'T1', creatorId: null, campaignId: null, subject: '', createdAt: '', updatedAt: '' },
    ] as Thread[]
    const byThread = new Map<string, Message[]>()
    byThread.set('T1', [msg('inbound', 'Bob <bob@example.com>')])
    const result = await enrichUnmatchedFromMessages(threads, byThread)
    expect(result.size).toBe(0)
  })
})
