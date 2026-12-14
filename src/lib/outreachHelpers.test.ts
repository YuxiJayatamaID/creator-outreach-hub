import { describe, expect, it } from 'vitest'
import {
  CATEGORY_FROM_STATUS,
  FOLLOWUP_AFTER_DAYS,
  awaitingDays,
  buildOwnerList,
  campaignFromThread,
  followUpPhrase,
  buildThreadByCreator,
  categoryFromCandidate,
  categoryFromIdle,
  latestMessageOf,
  messageTime,
  renderTemplate,
  snippetOf,
  sortMessagesOldestFirst,
} from './outreachHelpers'
import type { CreatorRecord, Message, Thread } from '../types/outreach'

const DAY = 86_400_000
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString()

describe('outreachHelpers · unit', () => {
  describe('renderTemplate', () => {
    it('substitutes {key} literals from the context', () => {
      const out = renderTemplate('Hi {name}, code {code}.', { name: 'Julia', code: 'X-1' })
      expect(out).toBe('Hi Julia, code X-1.')
    })

    it('renders conditional {{key}}...{{/key}} blocks only when the value is truthy', () => {
      const tpl = 'A {{offer}}Offer included{{/offer}} B {{link}}please click{{/link}} C'
      // Removed blocks leave their surrounding spaces in place (harmless for prose).
      expect(renderTemplate(tpl, { offer: 'yes' })).toBe('A Offer included B  C')
      expect(renderTemplate(tpl, { offer: '', link: 'x' })).toBe('A  B please click C')
      expect(renderTemplate(tpl, { offer: 'yes', link: 'go' })).toBe('A Offer included B please click C')
    })

    it('collapses runs of 3+ newlines to 2 and trims leading/trailing newlines', () => {
      const out = renderTemplate('a\n\n\n\nb\n\n\nc\n\n\n', {})
      expect(out).toBe('a\n\nb\n\nc')
    })
  })

  describe('snippetOf', () => {
    it('keeps short bodies intact and collapsed', () => {
      expect(snippetOf('  hello\n  world  ')).toBe('hello world')
    })
    it('caps at 120 chars with an ellipsis', () => {
      const long = 'x'.repeat(200)
      const s = snippetOf(long)
      expect(s).toHaveLength(121)
      expect(s.endsWith('…')).toBe(true)
      expect(s.slice(0, 120)).toBe('x'.repeat(120))
    })
    it('returns empty string for missing input', () => {
      expect(snippetOf()).toBe('')
      expect(snippetOf(undefined)).toBe('')
    })
  })

  describe('awaitingDays', () => {
    it('counts whole days elapsed for a past date', () => {
      expect(awaitingDays(daysAgo(10))).toBe(10)
    })
    it('returns 0 for a future date / missing / invalid', () => {
      expect(awaitingDays(daysAgo(-5))).toBe(0)
      expect(awaitingDays(undefined)).toBe(0)
      expect(awaitingDays('not-a-date')).toBe(0)
    })
  })

  describe('followUpPhrase', () => {
    it('renders real idle gaps as "N days" (plural + singular)', () => {
      expect(followUpPhrase(daysAgo(3))).toBe('3 days')
      expect(followUpPhrase(daysAgo(1))).toBe('1 day')
    })
    it('renders unknown/zero/missing gaps as "a while" (not "0 days")', () => {
      expect(followUpPhrase(undefined)).toBe('a while')
      expect(followUpPhrase('')).toBe('a while')
      expect(followUpPhrase('not-a-date')).toBe('a while')
      expect(followUpPhrase(daysAgo(0))).toBe('a while')
    })
  })

  describe('campaignFromThread', () => {
    it('prefers the linked campaign name when present', () => {
      expect(campaignFromThread('Black Friday', 'Re: something')).toBe('Black Friday')
    })
    it('falls back to the thread subject with reply prefixes stripped', () => {
      expect(campaignFromThread(undefined, 'Re: Exclusive Brands')).toBe('Exclusive Brands')
      expect(campaignFromThread('', 'Fw: Collab')).toBe('Collab')
    })
    it('falls back to a generic label when nothing usable exists', () => {
      expect(campaignFromThread(undefined, '')).toBe('Creator Outreach')
      expect(campaignFromThread(undefined, undefined)).toBe('Creator Outreach')
    })
  })

  describe('CATEGORY_FROM_STATUS / categoryFromCandidate', () => {
    it('no longer buckets archived sample-stage statuses into samples', () => {
      // Request Sample pipeline archived — new inbound samples settle neutral.
      expect(CATEGORY_FROM_STATUS.interested).toBe('needs_reply')
      expect(CATEGORY_FROM_STATUS.sample_requested).toBe('needs_reply')
    })
    it('maps negotiation/paid statuses to paid', () => {
      expect(CATEGORY_FROM_STATUS.accepted).toBe('paid')
      expect(CATEGORY_FROM_STATUS.offer_sent).toBe('paid')
    })
    it('returns null for neutral/declined so no false category signal is emitted', () => {
      expect(categoryFromCandidate('declined')).toBeNull()
      expect(categoryFromCandidate(undefined)).toBeNull()
      expect(categoryFromCandidate('')).toBeNull()
    })
    it('returns the mapped category for strong signals', () => {
      expect(categoryFromCandidate('interested')).toBeNull()
      expect(categoryFromCandidate('showcase_updated')).toBe('showcase')
      expect(categoryFromCandidate('accepted')).toBe('paid')
    })
  })

  describe('buildOwnerList (regression: history hidden when proxy empty)', () => {
    const rec = (id: string): CreatorRecord => ({ id, email: `${id}@example.com` } as CreatorRecord)

    it('still emits an owner for every thread even when the proxy returned nothing', () => {
      const list = buildOwnerList(['a', 'b'], new Map())
      expect(list).toEqual([{ id: 'a' }, { id: 'b' }])
    })

    it('enriches with proxy records when available', () => {
      const list = buildOwnerList(['a', 'b'], new Map([['a', rec('a')]]))
      expect(list[0]).toEqual(rec('a'))
      expect(list[1]).toEqual({ id: 'b' })
    })

    it('dedupes owners and preserves first-seen order', () => {
      const list = buildOwnerList(['x', 'y', 'x'], new Map([['x', rec('x')], ['y', rec('y')]]))
      expect(list.map((c) => c.id)).toEqual(['x', 'y'])
    })

    it('returns empty when there are no threads', () => {
      expect(buildOwnerList([], new Map())).toEqual([])
    })
  })

  describe('buildThreadByCreator (regression: history hidden when creatorId is null)', () => {
    const thread = (id: string, extra: Partial<Thread> = {}): Thread =>
      ({ id, creatorId: null, archivedAt: null, subject: `s${id}`, ...extra }) as Thread

    it('keeps threads whose creatorId is null, keyed by "thread:<id>"', () => {
      const map = buildThreadByCreator([thread('5'), thread('9')])
      expect([...map.keys()]).toEqual(['thread:5', 'thread:9'])
      expect(map.get('thread:5')!.id).toBe('5')
    })

    it('keys matched threads by creatorId (grouping parallel tracks)', () => {
      const map = buildThreadByCreator([
        thread('1', { creatorId: 'c1' }),
        thread('2', { creatorId: 'c1' }),
        thread('3', { creatorId: 'c2' }),
      ])
      expect([...map.keys()].sort()).toEqual(['c1', 'c2'])
    })

    it('excludes archived threads', () => {
      const map = buildThreadByCreator([
        thread('1', { creatorId: 'c1' }),
        thread('2', { creatorId: 'c1', archivedAt: daysAgo(1) }),
      ])
      expect([...map.keys()]).toEqual(['c1'])
    })

    it('keeps the most recent thread per owner', () => {
      const map = buildThreadByCreator([
        thread('old', { creatorId: 'c1', lastMessageAt: daysAgo(5) }),
        thread('new', { creatorId: 'c1', lastMessageAt: daysAgo(1) }),
      ])
      expect(map.get('c1')!.id).toBe('new')
    })
  })

  describe('categoryFromIdle', () => {
    it('never flags inbound messages as follow-ups', () => {
      expect(categoryFromIdle('inbound', daysAgo(10))).toBe('needs_reply')
    })
    it('flags outbound threads idle >= follow-up threshold as follow_up', () => {
      expect(categoryFromIdle('outbound', daysAgo(FOLLOWUP_AFTER_DAYS))).toBe('follow_up')
    })
    it('keeps freshly active outbound threads as needs_reply', () => {
      expect(categoryFromIdle('outbound', daysAgo(1))).toBe('needs_reply')
    })
    it('does not override engagement even when idle', () => {
      expect(categoryFromIdle('outbound', daysAgo(10), true)).toBe('needs_reply')
    })
    it('treats missing date as not yet idle', () => {
      expect(categoryFromIdle('outbound', undefined)).toBe('needs_reply')
    })
  })

  describe('latestMessageOf + sortMessagesOldestFirst (regression: "msgs[0]" assumed newest)', () => {
    const msg = (id: string, receivedAt: string): Message =>
      ({ id, threadId: 't', receivedAt } as unknown as Message)

    it('latestMessageOf picks the newest by timestamp from an unsorted array', () => {
      const msgs = [msg('old', daysAgo(9)), msg('mid', daysAgo(4)), msg('new', daysAgo(1))]
      expect(latestMessageOf(msgs)!.id).toBe('new')
    })

    it('latestMessageOf prefers receivedAt and falls back to sentAt', () => {
      const d2 = daysAgo(2)
      const d1 = daysAgo(1)
      const a = msg('a', d2)
      const b = msg('b', d1)
      expect(messageTime(a)).toBe(d2)
      expect(messageTime(b)).toBe(d1)
      expect(latestMessageOf([a, b])!.id).toBe('b')
    })

    it('sortMessagesOldestFirst orders oldest first so newest renders at bottom', () => {
      const msgs = [msg('new', daysAgo(1)), msg('old', daysAgo(9)), msg('mid', daysAgo(4))]
      expect([...msgs].sort(sortMessagesOldestFirst).map((m) => m.id)).toEqual(['old', 'mid', 'new'])
    })
  })
})
