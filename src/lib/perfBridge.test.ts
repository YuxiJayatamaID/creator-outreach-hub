import { afterEach, describe, expect, it } from 'vitest'
import { resetPerfBridgeCache, resolvePerfHandle, resolvePerfHandles } from './perfBridge'
import { resetOutreachService, setOutreachService } from '../services/outreach.service'
import type { CreatorRecord, Message } from '../types/outreach'

const creator = (email: string, tiktok: string): CreatorRecord => ({
  id: 'C1',
  email,
  normalizedEmail: email.toLowerCase(),
  normalizedTiktok: tiktok,
  followers: 1000,
})

const fakeService = {
  resolveCreators: async (q: { search?: string; email?: string }) => {
    if (q.search === 'alice_tiktok') return [creator('alice@example.com', 'alice_tiktok')]
    if (q.search === 'bob_tiktok') return [creator('bob@example.com', 'bob_tiktok')]
    return []
  },
} as any

const msg = (threadId: string, from: string, receivedAt: string): Message =>
  ({
    id: 'm',
    threadId,
    creatorId: null,
    campaignId: null,
    direction: 'inbound',
    fromAddress: from,
    subject: '',
    body: '',
    sentAt: receivedAt,
    receivedAt,
    importedAt: '',
    isDuplicate: false,
  }) as Message

afterEach(() => {
  resetOutreachService()
  resetPerfBridgeCache()
})

describe('resolvePerfHandle', () => {
  it('resolves handle → creator email', async () => {
    setOutreachService(fakeService)
    const link = await resolvePerfHandle('alice_tiktok', [])
    expect(link?.email).toBe('alice@example.com')
    expect(link?.creator.normalizedTiktok).toBe('alice_tiktok')
    expect(link?.threadId).toBeUndefined()
  })

  it('matches an existing thread by sender email', async () => {
    setOutreachService(fakeService)
    const messages = [msg('T9', 'Alice <alice@example.com>', '2026-11-30T10:00:00Z')]
    const link = await resolvePerfHandle('alice_tiktok', messages)
    expect(link?.threadId).toBe('T9')
    expect(link?.ownerId).toBe('thread:T9')
  })

  it('returns null for unknown handle', async () => {
    setOutreachService(fakeService)
    const link = await resolvePerfHandle('nobody', [])
    expect(link).toBeNull()
  })
})

describe('resolvePerfHandles', () => {
  it('resolves multiple handles in a map', async () => {
    setOutreachService(fakeService)
    const messages = [msg('T1', 'Bob <bob@example.com>', '2026-11-28T09:00:00Z')]
    const map = await resolvePerfHandles(['alice_tiktok', 'bob_tiktok'], messages)
    expect(map.get('alice_tiktok')?.email).toBe('alice@example.com')
    expect(map.get('bob_tiktok')?.threadId).toBe('T1')
    expect(map.size).toBe(2)
  })
})
