import { describe, expect, it } from 'vitest'
import { decideCategory, matchesInboxSearch, type CategoryDecisionInput } from './filterLogic'

const DAY = 86_400_000
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString()

describe('Inbox search after full catalog enrichment', () => {
  const owners = [
    ['Alice', 'alice@example.com', '@alice.tok', 'Collaboration inquiry'],
    ['Bob', 'bob@example.com', '@bob.tok', 'Hi there'],
    ['Cara', 'cara@example.com', '@cara.tok', 'Paid Collaboration'],
  ]

  it('filters the complete owner list instead of restoring every catalog match', () => {
    expect(owners.filter((fields) => matchesInboxSearch('Alice', fields))).toEqual([owners[0]])
    expect(owners.filter((fields) => matchesInboxSearch('nobody-matches', fields))).toEqual([])
  })

  it('supports email, handle, thread subject and case-insensitive multiword queries', () => {
    for (const query of ['alice@example.com', '@ALICE.TOK', 'collaboration inquiry', ' ALICE inquiry ']) {
      expect(matchesInboxSearch(query, owners[0])).toBe(true)
    }
    expect(matchesInboxSearch('alice nonexistent', owners[0])).toBe(false)
  })

  it('matches unmatched-thread fallback identities and resets on an empty query', () => {
    expect(matchesInboxSearch('new.sender', [undefined, null, 'new.sender@example.com'])).toBe(true)
    expect(matchesInboxSearch('Sample request', [null, 'Sample request'])).toBe(true)
    expect(owners.filter((fields) => matchesInboxSearch('  ', fields))).toEqual(owners)
    expect(matchesInboxSearch('Alice', [null, undefined])).toBe(false)
  })
})

const base = (over: Partial<CategoryDecisionInput> = {}): CategoryDecisionInput => ({
  dueFollowup: false,
  protected_: false,
  manualCategory: null,
  candidateCategory: null,
  latestDirection: 'inbound',
  latestReceivedAt: daysAgo(0),
  ...over,
})

describe('decideCategory · precedence', () => {
  it('due follow-up always wins (overrides manual + candidate)', () => {
    expect(
      decideCategory(base({ dueFollowup: true, manualCategory: 'showcase', candidateCategory: 'paid' })),
    ).toBe('follow_up')
  })

  it('protected sender always yields follow_up', () => {
    expect(decideCategory(base({ protected_: true, candidateCategory: 'paid' }))).toBe('follow_up')
  })

  it('manual category is used as-is', () => {
    expect(decideCategory(base({ manualCategory: 'showcase' }))).toBe('showcase')
    expect(decideCategory(base({ manualCategory: 'paid' }))).toBe('paid')
    expect(decideCategory(base({ manualCategory: 'follow_up' }))).toBe('follow_up')
    expect(decideCategory(base({ manualCategory: 'needs_reply' }))).toBe('needs_reply')
    expect(decideCategory(base({ manualCategory: 'samples' }))).toBe('samples')
  })

  it('manual "deal" maps to paid', () => {
    expect(decideCategory(base({ manualCategory: 'deal' }))).toBe('paid')
  })

  it('AI candidate category wins over the direction fallback', () => {
    expect(decideCategory(base({ candidateCategory: 'showcase', latestDirection: 'outbound' }))).toBe('showcase')
    expect(decideCategory(base({ candidateCategory: 'paid', latestDirection: 'outbound' }))).toBe('paid')
  })

  it('candidate resolving to needs_reply is ignored (falls through)', () => {
    expect(decideCategory(base({ candidateCategory: 'needs_reply', latestDirection: 'inbound' }))).toBe('needs_reply')
  })
})

describe('decideCategory · fallback by last message', () => {
  it('no latest message → needs_reply', () => {
    expect(decideCategory(base({ latestDirection: null, latestReceivedAt: null }))).toBe('needs_reply')
  })

  it('latest message inbound → needs_reply', () => {
    expect(decideCategory(base({ latestDirection: 'inbound', latestReceivedAt: daysAgo(10) }))).toBe('needs_reply')
  })

  it('latest outbound + idle < 3 days → needs_reply', () => {
    expect(decideCategory(base({ latestDirection: 'outbound', latestReceivedAt: daysAgo(1) }))).toBe('needs_reply')
  })

  it('latest outbound + idle ≥ 3 days → follow_up', () => {
    expect(decideCategory(base({ latestDirection: 'outbound', latestReceivedAt: daysAgo(4) }))).toBe('follow_up')
    expect(decideCategory(base({ latestDirection: 'outbound', latestReceivedAt: daysAgo(3) }))).toBe('follow_up')
  })

  it('outbound with no timestamp → needs_reply (0 idle)', () => {
    expect(decideCategory(base({ latestDirection: 'outbound', latestReceivedAt: null, latestSentAt: null }))).toBe(
      'needs_reply',
    )
  })

  it('uses sentAt as fallback when receivedAt is missing', () => {
    expect(
      decideCategory(base({ latestDirection: 'outbound', latestReceivedAt: null, latestSentAt: daysAgo(5) })),
    ).toBe('follow_up')
  })

  it('respects a custom followupAfterDays threshold', () => {
    expect(
      decideCategory(base({ latestDirection: 'outbound', latestReceivedAt: daysAgo(7), followupAfterDays: 10 })),
    ).toBe('needs_reply')
  })
})
