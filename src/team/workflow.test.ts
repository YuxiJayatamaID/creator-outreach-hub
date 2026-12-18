import { describe, expect, it } from 'vitest'
import { classify, defaults } from './workflow'
import { compose, setup, type Campaign } from './model'
import { canReply, due, preview, advance, type Thread } from './queue'

describe('Creator replies', () => {
  it('does not turn questions, unavailable samples or quoted instructions into submission evidence', () => {
    expect(classify('I sent in my request for samples.', defaults).sample).toBe('Submitted')
    expect(classify("I can't request a sample", defaults).sample).toBe('Blocked')
    expect(classify('Can I request a sample?', defaults).sample).toBe('Interested')
    expect(
      classify('All set!\nOn Thursday, Alex wrote:\nPlease add it to your Showcase', defaults).review,
    ).toBe(true)
    expect(classify('Haven’t added it to the showcase yet.', defaults).claimed).toBe(false)
  })
  it('drafts one reply without inventing eligibility and restores personal settings independently', () => {
    const thread: Thread = {
      id: 'test',
      campaign: 'Spring',
      email: 'ali@example.invalid',
      subject: 'Hello',
      name: 'Ali',
      unread: true,
      messages: [
        { at: 1, inbound: true, text: 'Added it to my showcase. Are there paid posts? Can I get a sample?' },
      ],
    }
    const campaign: Campaign = {
      name: 'Spring',
      product: 'Brush',
      terms: '',
      showcase: true,
      faq: '',
      forbidden: '',
    }
    const reply = compose(thread, defaults, campaign)
    for (const phrase of ['Ali', 'Showcase', 'paid', 'sample']) expect(reply).toContain(phrase)
    expect(reply).not.toMatch(/approved|guaranteed/)
    expect(setup({ name: 'Joy', delay: 5 }, { ...defaults, gap: 7 })).toMatchObject({
      name: 'Joy',
      delay: 5,
      gap: 7,
    })
  })
  it('deduplicates a bulk batch and cancels pending follow-ups on a new inbound', () => {
    const t: Thread = {
      id: '1',
      name: 'Ana',
      email: 'ana@example.invalid',
      campaign: 'Spring',
      subject: 'Hello',
      unread: false,
      messages: [{ at: 1, inbound: false, text: 'Hi' }],
    }
    const now = Date.UTC(2026, 4, 1, 6)
    expect(due(t, defaults, now)).toBe(true)
    const batch = preview([t, t], [t], defaults, [], () => 'Check in', 'bulk', now)
    expect(batch.map((b) => b.status)).toEqual(['Queued', 'Skipped'])
    t.messages.push({ at: now + 1, inbound: true, text: 'I would love a sample' })
    expect(advance([t], batch, defaults, now + 360000).outbox[0].status).toBe('Cancelled')
    expect(due(t, defaults, now)).toBe(false)
  })
  it('honors removal across campaigns and distinguishes an offer decline', () => {
    const t = (campaign: string, text: string): Thread => ({
      id: campaign,
      email: 'TEST@example.invalid',
      name: 'Casey',
      campaign,
      subject: 'Invite',
      unread: true,
      messages: [{ at: 1, inbound: true, text }],
    })
    const first = t('Spring', 'Can you send samples?')
    expect(canReply(first, [first, t('Fall', 'No thanks, not interested in this campaign.')], defaults)).toBe(
      '',
    )
    expect(canReply(first, [first, t('Fall', 'Please stop contacting me.')], defaults)).toBe('Opt-out')
  })
  it('keeps all requests, distinguishes a claim from proof and uses the strictest review', () => {
    const result = classify(
      "I've added it to my showcase. Can I get samples? My rate is $300 per video.",
      defaults,
    )
    expect(result.labels).toEqual(expect.arrayContaining(['Showcase', 'Sample', 'Paid']))
    expect(result.primary).toBe('Paid')
    expect(result.claimed).toBe(true)
    expect(result.mode).toBe('Manual')
  })
})
