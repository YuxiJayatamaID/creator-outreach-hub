import { describe, expect, it } from 'vitest'
import { MockClassifier } from './mockClassifier'
import type { Message } from '../../types/outreach'

function msg(body: string, subject = 'Inquiry'): Message {
  return {
    id: 'm1',
    threadId: 't1',
    creatorId: null,
    campaignId: null,
    direction: 'inbound',
    fromAddress: 'x@example.com',
    subject,
    body,
    sentAt: '2026-10-01T00:00:00.000Z',
    receivedAt: '2026-10-01T00:00:00.000Z',
    importedAt: '2026-10-01T00:00:00.000Z',
    matchStatus: 'matched',
    isDuplicate: false,
  }
}

describe('MockClassifier', () => {
  const c = new MockClassifier()

  it('proposes Sample interest for sample keywords', async () => {
    const proposals = await c.classify(msg("Hi! I'm interested in collaborating and want a sample."))
    const sample = proposals.find((p) => p.workflow === 'sample')
    expect(sample).toBeTruthy()
    expect(sample!.proposedStatus).toBe('interested')
    expect(sample!.needsReview).toBe(false)
  })

  it('proposes Paid negotiation for paid keywords', async () => {
    const proposals = await c.classify(msg('What are your paid sponsorship rates?'))
    const paid = proposals.find((p) => p.workflow === 'paid')
    expect(paid).toBeTruthy()
    expect(paid!.proposedStatus).toBe('negotiating')
  })

  it('proposes Paid negotiation for an explicit rate card', async () => {
    const proposals = await c.classify(msg('1 Video: $200\n3 Videos: $300\nIf these rates work, please reach out.'))
    const paid = proposals.find((p) => p.workflow === 'paid')
    expect(paid).toBeTruthy()
    expect(paid!.proposedStatus).toBe('negotiating')
    expect(paid!.needsReview).toBe(false)
  })

  it('proposes Paid negotiation for a flat fee', async () => {
    const proposals = await c.classify(msg("I charge a flat fee of $600 for collaborations."))
    expect(proposals.some((p) => p.workflow === 'paid')).toBe(true)
  })

  it('can return both Sample and Paid for one message', async () => {
    const proposals = await c.classify(msg('I want a sample and can also discuss paid rates.'))
    expect(proposals.some((p) => p.workflow === 'sample')).toBe(true)
    expect(proposals.some((p) => p.workflow === 'paid')).toBe(true)
  })

  it('never invents evidence — the quote is a real substring of the body', async () => {
    const body = 'Hello! Please send me a free sample to try.'
    const proposals = await c.classify(msg(body))
    const sample = proposals.find((p) => p.workflow === 'sample')
    expect(sample).toBeTruthy()
    expect(body.includes(sample!.evidenceText ?? '')).toBe(true)
  })

  it('returns Needs Review with low confidence when intent is unclear', async () => {
    const proposals = await c.classify(msg('Thanks for reaching out.'))
    expect(proposals).toHaveLength(1)
    expect(proposals[0].needsReview).toBe(true)
    expect(proposals[0].confidence).toBeLessThan(0.5)
  })
})
